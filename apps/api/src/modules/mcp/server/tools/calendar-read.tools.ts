import { z } from 'zod';

import { Prisma, SportType } from '@openathlete/database';
import { isClubStaff, strengthLogSchema } from '@openathlete/shared';

import { formatZoned, zonedClock } from 'src/common/utils/time-zone';
import { accessibleBy } from 'src/modules/auth/services/casl-prisma';
import {
  STREAM_SELECT,
  readStream,
} from 'src/modules/core/helpers/stored-stream';
import { libraryWhere } from 'src/modules/core/helpers/template-library';

import { mcpUrls } from '../../mcp-urls';
import {
  MAX_STREAM_POINTS,
  STREAM_CHANNELS,
  averageStreams,
} from '../activity-streams';
import { ToolError, athleteIdInput, run } from '../context';
import { localDate, localRange } from '../dates';
import { FILE_LINK_TTL_MS, signFileLink } from '../file-link';
import {
  CALENDAR_INCLUDE,
  EVENT_TYPE_OF_KIND,
  GARMIN_ATTRIBUTION,
  activitySource,
  calendarItemSchema,
  paceMeters,
  periodSchema,
  speedFields,
  toCalendarItem,
  toPeriod,
  workoutOf,
} from '../presenters';
import { workoutOutputSchema } from '../workout-format';
import { READ_ONLY, ToolRegistrar, registerTool, zoneNamesOf } from './deps';

const round = (value: number, digits = 0) =>
  Math.round(value * 10 ** digits) / 10 ** digits;

const calendarOutput = (healthFree: boolean) =>
  z.object({
    athleteId: z.number(),
    timeZone: z.string(),
    today: z.string(),
    from: z.string(),
    to: z.string(),
    items: z.array(calendarItemSchema()),
    periods: z.array(periodSchema(healthFree)),
  });

const sessionOutput = (mentionsWriteTools: boolean) =>
  z.object({
    session: calendarItemSchema(),
    workoutSteps: workoutOutputSchema
      .optional()
      .describe(
        mentionsWriteTools
          ? 'The structured workout, in the format update_session takes'
          : 'The structured workout',
      ),
    doneActivity: calendarItemSchema().optional(),
  });

const activityOutput = z.object({
  activity: calendarItemSchema(),
  laps: z
    .array(
      z.object({
        name: z.string().optional(),
        type: z.string(),
        minutes: z.number(),
        distanceKm: z.number().optional(),
        avgHeartRate: z.number().optional(),
        avgPower: z.number().optional(),
        avgPace: z.string().optional(),
        avgSpeedKmh: z.number().optional(),
      }),
    )
    .describe('Laps or detected workout steps'),
  feedback: z
    .array(z.object({ question: z.string(), answer: z.string() }))
    .describe("The athlete's answers after the activity"),
  strength: z
    .object({
      sets: z.array(
        z.object({
          exercise: z.string(),
          exerciseRef: z.string().optional(),
          reps: z.number().optional(),
          seconds: z.number().optional(),
          loadKg: z.number().optional(),
          skipped: z.literal(true).optional(),
        }),
      ),
      amrapRounds: z
        .array(z.number())
        .optional()
        .describe('Rounds done of each AMRAP block'),
    })
    .optional()
    .describe('Strength: every set as done, in order, whatever was planned'),
  plannedSession: calendarItemSchema().optional(),
});

/** The sets an athlete logged in the session player; nothing without a log */
function strengthFields(raw: unknown) {
  const log = strengthLogSchema.safeParse(raw);
  if (!log.success) return {};
  const rounds = Object.values(log.data.amrapRounds);
  return {
    strength: {
      sets: log.data.sets.map((set) => ({
        exercise: set.name,
        ...(set.exerciseRef && { exerciseRef: set.exerciseRef }),
        ...(set.reps !== null && { reps: set.reps }),
        ...(set.seconds !== null && { seconds: set.seconds }),
        ...(set.load !== null && { loadKg: set.load }),
        ...(set.skipped && { skipped: true as const }),
      })),
      ...(rounds.length > 0 && { amrapRounds: rounds }),
    },
  };
}

const series = (unit: string) =>
  z.array(z.number().nullable()).optional().describe(unit);

const streamsBase = z.object({
  eventId: z.number(),
  sport: z.string(),
  start: z.string().describe('Local start time with UTC offset'),
  intervalSeconds: z
    .number()
    .describe(
      `Seconds each point averages: wider than asked when the window would hold more than ${MAX_STREAM_POINTS} points`,
    ),
  window: z.object({ fromSeconds: z.number(), toSeconds: z.number() }),
  points: z.number(),
  t: z
    .array(z.number())
    .describe('Start of each interval, in seconds from the start'),
  heartrate: series('bpm'),
  altitude: series('m'),
  paceSecondsPerKm: series('Foot sports'),
  paceSecondsPer100m: series('Swimming'),
  paceSecondsPer500m: series('Rowing'),
  speedKmh: series('Other sports'),
  cadence: series('rpm, or steps per minute as the device records it'),
  watts: series('W'),
  distanceKm: series('Distance covered at the end of each interval'),
  stanceTime: series(
    'Ground contact time in ms, null where none was recorded, as on a walk',
  ),
  verticalOscillation: series('mm, null where none was recorded'),
  verticalRatio: series(
    'Vertical oscillation over step length, in %, null where none was recorded',
  ),
  stepLength: series('mm, null where none was recorded'),
  respiration: series('Breaths per minute, null where none was recorded'),
  source: z.string().optional(),
  attribution: z
    .string()
    .optional()
    .describe(
      "The source's attribution notice, present on Garmin-sourced activities",
    ),
});

const activityFileOutput = z.object({
  eventId: z.number(),
  format: z.enum(['FIT', 'GPX', 'TCX']),
  sizeBytes: z.number(),
  sha256: z.string().describe('Of the file, to check the download'),
  url: z.string().describe('Opens with a plain GET, without any header'),
  expiresAt: z.string().describe('When the url stops working, in UTC'),
});

// The ChatGPT profile never serves positions, so its schemas don't name them
const streamsOutput = (healthFree: boolean) =>
  healthFree
    ? streamsBase
    : streamsBase.extend({
        position: z
          .array(z.tuple([z.number(), z.number()]).nullable())
          .optional()
          .describe(
            '[latitude, longitude] recorded nearest the middle of each interval, null without a fix',
          ),
      });

/** Where an activity went reveals where its athlete lives */
const POSITION = 'position';

// Slower than a slow walk is standing still, where a pace would run to hours
const MOVING_SPEED = 0.5;
const PACE_KEYS: Record<
  number,
  'paceSecondsPerKm' | 'paceSecondsPer100m' | 'paceSecondsPer500m'
> = {
  1000: 'paceSecondsPerKm',
  100: 'paceSecondsPer100m',
  500: 'paceSecondsPer500m',
};

/** A pace series for foot, swim and rowing sports, a speed otherwise */
function speedSeries(sport: string, speed: (number | null)[]) {
  const meters = paceMeters(sport);
  const key = meters ? PACE_KEYS[meters] : undefined;
  if (!meters || !key) {
    return {
      speedKmh: speed.map((v) => (v === null ? null : round(v * 3.6, 1))),
    };
  }
  // Swimmers and rowers move slower than a walk and still race
  const moving = meters === 1000 ? MOVING_SPEED : 0.2;
  return {
    [key]: speed.map((v) =>
      v === null || v < moving ? null : Math.round(meters / v),
    ),
  };
}

const rounded = (values: (number | null)[], digits = 0) =>
  values.map((v) => (v === null ? null : round(v, digits)));

const activitiesOutput = z.object({
  athleteId: z.number(),
  from: z.string(),
  to: z.string(),
  count: z.number(),
  truncated: z
    .boolean()
    .describe('More activities than the limit: narrow the range'),
  activities: z.array(calendarItemSchema()),
});

const templateSchema = calendarItemSchema()
  .omit({
    eventId: true,
    date: true,
    start: true,
    status: true,
    doneActivityId: true,
    doneWithoutRecording: true,
    completion: true,
  })
  .extend({
    templateId: z.number(),
    folder: z.string().optional(),
    club: z
      .string()
      .optional()
      .describe(
        "The club whose shared library holds it; omitted: the user's own",
      ),
    workoutSteps: workoutOutputSchema.optional(),
  });

const templatesOutput = z.object({ templates: z.array(templateSchema) });

const kindsInput = z
  .array(z.enum(['training', 'race', 'note', 'activity', 'questionnaire']))
  .optional()
  .describe('Only these kinds of items; all by default');

export const registerCalendarReadTools: ToolRegistrar = (server, ctx, deps) => {
  const prisma = deps.prisma;
  const calendar = calendarOutput(ctx.healthFree);
  const session = sessionOutput(ctx.mentionsWriteTools);

  registerTool(
    server,
    'get_calendar',
    {
      title: 'Calendar',
      description:
        'Planned sessions, races, notes and done activities between two dates (at most 92 days), with the periods overlapping them. Planned sessions show their workout in one line and whether they were done or missed; activities show their metrics and load.',
      inputSchema: {
        athleteId: athleteIdInput,
        from: localDate().describe('First day, YYYY-MM-DD'),
        to: localDate().describe('Last day, included, YYYY-MM-DD'),
        types: kindsInput,
      },
      outputSchema: calendar,
      annotations: READ_ONLY,
    },
    ({ athleteId, from, to, types }) =>
      run(calendar, async () => {
        const scope = await ctx.athlete(athleteId);
        const { start, end } = localRange(from, to, scope.timeZone, 92);
        const ability = await deps.abilities.getFor({ user: ctx.user });
        const [events, periods, zoneNames] = await Promise.all([
          prisma.event.findMany({
            where: {
              AND: [
                accessibleBy(ability, 'read').Event,
                { athleteId: scope.athleteId },
                { startDate: { gte: start, lte: end } },
                ...(types?.length
                  ? [
                      {
                        type: {
                          in: types.map((kind) => EVENT_TYPE_OF_KIND[kind]),
                        },
                      },
                    ]
                  : []),
              ],
            },
            include: CALENDAR_INCLUDE,
            orderBy: { startDate: 'asc' },
          }),
          prisma.cycle.findMany({
            where: {
              athleteId: scope.athleteId,
              startDate: { lte: end },
              endDate: { gte: start },
            },
            orderBy: { startDate: 'asc' },
          }),
          zoneNamesOf(deps, scope.athleteId),
        ]);
        const day = (instant: Date) => zonedClock(instant, scope.timeZone).date;
        return {
          athleteId: scope.athleteId,
          timeZone: scope.timeZone,
          today: scope.today,
          from,
          to,
          items: events.map((event) =>
            toCalendarItem(event, scope.timeZone, scope.today, zoneNames),
          ),
          periods: periods.map((period) =>
            toPeriod(period, day, ctx.healthFree),
          ),
        };
      }),
  );

  /** An event the user can read, with what the presenters need */
  const readEvent = async (eventId: number) => {
    const scope = await ctx.athleteOfEvent(eventId);
    const ability = await deps.abilities.getFor({ user: ctx.user });
    const event = await prisma.event.findFirst({
      where: { AND: [{ eventId }, accessibleBy(ability, 'read').Event] },
      include: CALENDAR_INCLUDE,
    });
    if (!event) {
      throw new ToolError(`Event ${eventId} not found.`);
    }
    return { scope, event, ability };
  };

  registerTool(
    server,
    'get_session',
    {
      title: 'Session details',
      description: `One planned session or race in full: its structured workout step by step, strength sessions as exercises with sets${ctx.mentionsWriteTools ? ' (in the format update_session takes)' : ''}, and the activity that fulfilled it, if any.`,
      inputSchema: {
        eventId: z.number().int().describe('eventId from get_calendar'),
      },
      outputSchema: session,
      annotations: READ_ONLY,
    },
    ({ eventId }) =>
      run(session, async () => {
        const { scope, event, ability } = await readEvent(eventId);
        const zoneNames = await zoneNamesOf(deps, scope.athleteId);
        const doneId =
          event.training?.relatedActivity?.eventId ??
          event.competition?.relatedActivity?.eventId;
        const done = doneId
          ? await prisma.event.findFirst({
              where: {
                AND: [{ eventId: doneId }, accessibleBy(ability, 'read').Event],
              },
              include: CALENDAR_INCLUDE,
            })
          : null;
        const workoutSteps = workoutOf(event, zoneNames);
        return {
          session: toCalendarItem(
            event,
            scope.timeZone,
            scope.today,
            zoneNames,
          ),
          ...(workoutSteps && { workoutSteps }),
          ...(done && {
            doneActivity: toCalendarItem(
              done,
              scope.timeZone,
              scope.today,
              zoneNames,
            ),
          }),
        };
      }),
  );

  registerTool(
    server,
    'get_activity',
    {
      title: 'Activity details',
      description: ctx.healthFree
        ? 'One done activity in full: metrics, laps, the strength sets done and the planned session it fulfilled.'
        : "One done activity in full: metrics, laps, the strength sets done, the athlete's feedback answers (feelings, pain, notes) and the planned session it fulfilled.",
      inputSchema: {
        eventId: z.number().int().describe('eventId of the activity'),
      },
      outputSchema: activityOutput,
      annotations: READ_ONLY,
    },
    ({ eventId }) =>
      run(activityOutput, async () => {
        const { scope, event, ability } = await readEvent(eventId);
        if (!event.activity) {
          throw new ToolError(
            `Event ${eventId} is not an activity: use get_session for planned sessions.`,
          );
        }
        const [details, zoneNames] = await Promise.all([
          prisma.eventActivity.findUniqueOrThrow({
            where: { eventActivityId: event.activity.eventActivityId },
            select: {
              segments: { orderBy: { orderIndex: 'asc' } },
              strengthLog: true,
              feedbackQuestions: {
                where: { answerText: { not: null } },
                orderBy: { activityFeedbackQuestionId: 'asc' },
                select: { questionText: true, answerText: true },
              },
            },
          }),
          zoneNamesOf(deps, scope.athleteId),
        ]);
        const plannedId =
          event.activity.relatedTraining?.eventId ??
          event.activity.relatedCompetition?.eventId;
        const planned = plannedId
          ? await prisma.event.findFirst({
              where: {
                AND: [
                  { eventId: plannedId },
                  accessibleBy(ability, 'read').Event,
                ],
              },
              include: CALENDAR_INCLUDE,
            })
          : null;
        const sport = event.activity.sport;
        return {
          activity: toCalendarItem(
            event,
            scope.timeZone,
            scope.today,
            zoneNames,
          ),
          laps: details.segments.slice(0, 100).map((segment) => ({
            ...(segment.name && { name: segment.name }),
            type: segment.segmentType.toLowerCase(),
            minutes: round((segment.movingTime ?? 0) / 60, 1),
            ...(segment.distance && {
              distanceKm: round(segment.distance / 1000, 2),
            }),
            ...(segment.averageHeartrate && {
              avgHeartRate: round(segment.averageHeartrate),
            }),
            ...(segment.averageWatts && {
              avgPower: round(segment.averageWatts),
            }),
            ...(segment.averageSpeed
              ? speedFields(sport, segment.averageSpeed)
              : {}),
          })),
          // Free answers to questions on pain and injuries: no filter is
          // reliable enough, so the health-free profile gets none
          feedback: (ctx.healthFree ? [] : details.feedbackQuestions).map(
            (entry) => ({
              question: entry.questionText,
              answer: entry.answerText ?? '',
            }),
          ),
          ...strengthFields(details.strengthLog),
          ...(planned && {
            plannedSession: toCalendarItem(
              planned,
              scope.timeZone,
              scope.today,
              zoneNames,
            ),
          }),
        };
      }),
  );

  const activityStreamsOutput = streamsOutput(ctx.healthFree);
  const channelInput = ctx.healthFree
    ? z.enum(STREAM_CHANNELS)
    : z.enum([...STREAM_CHANNELS, POSITION]);

  registerTool(
    server,
    'get_activity_streams',
    {
      title: 'Activity streams',
      description: `An activity's heart rate, altitude, pace or speed, cadence, power, distance, respiration and running dynamics (ground contact time, vertical oscillation and ratio, step length) where the device recorded them, averaged over a chosen interval (30 s by default): the whole activity, or a window of it to zoom into a climb or an interval, down to 1 s. At most ${MAX_STREAM_POINTS} points: a longer window widens the interval. null where an interval holds no sample (timer paused, sensor lost). Running dynamics leave out gaps of over 15 s, such as walks, and respiration those of over a minute, while heart rate, pace and distance count them: do not compare them over an interval that mixes running and walking. Use it to judge heart-rate drift over a steady effort, climbs or pacing within a lap; get_activity gives the laps.${
        ctx.healthFree
          ? ''
          : ` Add 'position' to channels for the route, on your own activities only: [lat, lon] recorded nearest each interval's middle. A map reads well at 300 to 500 points.`
      }`,
      inputSchema: {
        eventId: z.number().int().describe('eventId of the activity'),
        intervalSeconds: z
          .number()
          .int()
          .min(1)
          .max(600)
          .default(30)
          .describe('Seconds each point averages'),
        fromSeconds: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Start of the window, in seconds from the start'),
        toSeconds: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe('End of the window, in seconds from the start'),
        channels: z
          .array(channelInput)
          .min(1)
          .optional()
          .describe(
            ctx.healthFree
              ? 'Default: every channel the activity recorded'
              : 'Default: every channel the activity recorded, except position',
          ),
      },
      outputSchema: activityStreamsOutput,
      annotations: READ_ONLY,
    },
    ({ eventId, intervalSeconds, fromSeconds, toSeconds, channels }) =>
      run(activityStreamsOutput, async () => {
        const { scope, event } = await readEvent(eventId);
        const position = channels?.includes(POSITION) ?? false;
        // Only the athlete reads their own route: not their coaches, and not
        // through the ChatGPT profile
        if (position && (ctx.healthFree || !scope.isSelf)) {
          throw new ToolError(
            'Positions are served only to the athlete, on their own activities: ask again without position.',
          );
        }
        const asked = channels?.filter(
          (channel): channel is (typeof STREAM_CHANNELS)[number] =>
            channel !== POSITION,
        );
        const activity = event.activity;
        if (!activity) {
          throw new ToolError(
            `Event ${eventId} is not an activity: use get_session for planned sessions.`,
          );
        }
        if (
          fromSeconds !== undefined &&
          toSeconds !== undefined &&
          toSeconds <= fromSeconds
        ) {
          throw new ToolError('toSeconds must come after fromSeconds.');
        }
        const row = await prisma.eventActivity.findUniqueOrThrow({
          where: { eventActivityId: activity.eventActivityId },
          select: STREAM_SELECT,
        });
        const stream = await readStream(row);
        // Only what the means read: route, temperature and the rest stay packed
        const needed = new Set<string>([
          'time',
          'timerPaused',
          'distance',
          ...(asked ?? STREAM_CHANNELS),
          ...(position ? ['latlng'] : []),
        ]);
        const averaged = stream
          ? averageStreams(
              Object.fromEntries(
                Object.entries(stream).filter(([key]) => needed.has(key)),
              ),
              {
                intervalSeconds,
                fromSeconds,
                toSeconds,
                channels: asked,
                position,
              },
            )
          : null;
        if (!averaged) {
          throw new ToolError(
            `Activity ${eventId} has no recorded streams: it was entered by hand or imported without samples.`,
          );
        }
        if (fromSeconds !== undefined && fromSeconds > averaged.fromSeconds) {
          throw new ToolError(
            `The window starts after the activity ends (${round(averaged.toSeconds)} s).`,
          );
        }
        const source = activitySource(activity.provider, activity.deviceName);
        return {
          eventId,
          sport: activity.sport,
          start: formatZoned(event.startDate, scope.timeZone),
          intervalSeconds: averaged.intervalSeconds,
          window: {
            fromSeconds: round(averaged.fromSeconds),
            toSeconds: round(averaged.toSeconds),
          },
          points: averaged.t.length,
          t: averaged.t.map((v) => round(v)),
          ...(averaged.heartrate && {
            heartrate: rounded(averaged.heartrate),
          }),
          ...(averaged.altitude && { altitude: rounded(averaged.altitude) }),
          ...(averaged.speed && speedSeries(activity.sport, averaged.speed)),
          ...(averaged.cadence && { cadence: rounded(averaged.cadence) }),
          ...(averaged.watts && { watts: rounded(averaged.watts) }),
          ...(averaged.distance && {
            distanceKm: averaged.distance.map((v) =>
              v === null ? null : round(v / 1000, 2),
            ),
          }),
          ...(averaged.stanceTime && {
            stanceTime: rounded(averaged.stanceTime),
          }),
          ...(averaged.verticalOscillation && {
            verticalOscillation: rounded(averaged.verticalOscillation, 1),
          }),
          ...(averaged.verticalRatio && {
            verticalRatio: rounded(averaged.verticalRatio, 1),
          }),
          ...(averaged.stepLength && {
            stepLength: rounded(averaged.stepLength),
          }),
          ...(averaged.respiration && {
            respiration: rounded(averaged.respiration),
          }),
          // 5 decimals: about a metre
          ...(averaged.position && {
            position: averaged.position.map((point) =>
              point ? [round(point[0], 5), round(point[1], 5)] : null,
            ),
          }),
          // Garmin's attribution, which its data keeps through an API
          ...(source && { source, attribution: GARMIN_ATTRIBUTION }),
        };
      }),
  );

  // Not in the ChatGPT profile: the file holds the route, and that profile's
  // tools stay as reviewed by OpenAI
  if (!ctx.healthFree) {
    registerTool(
      server,
      'get_activity_file',
      {
        title: 'Original activity file',
        description: `A link to download the file an activity was imported from (FIT, GPX or TCX), exactly as the watch or app wrote it, on your own activities only. Use it for what get_activity_streams does not give, such as the developer fields of a FIT, and only if you can run code: download the url (curl --fail-with-body -o) and parse the file with a library, never read it into the conversation. The link works for ${FILE_LINK_TTL_MS / 60_000} minutes and opens the file, route included, to anyone who has it: do not show or send it.`,
        inputSchema: {
          eventId: z.number().int().describe('eventId of the activity'),
        },
        outputSchema: activityFileOutput,
        annotations: READ_ONLY,
      },
      ({ eventId }) =>
        run(activityFileOutput, async () => {
          const { scope, event } = await readEvent(eventId);
          // The file holds the route: same rule as position in the streams
          if (!scope.isSelf) {
            throw new ToolError(
              'Original files are served only to the athlete, on their own activities.',
            );
          }
          if (!event.activity) {
            throw new ToolError(
              `Event ${eventId} is not an activity: use get_session for planned sessions.`,
            );
          }
          const file = await prisma.activityFile.findUnique({
            where: { eventActivityId: event.activity.eventActivityId },
            select: { format: true, size: true, sha256: true },
          });
          if (!file) {
            throw new ToolError(
              `Activity ${eventId} has no original file: not every source sends one, and this OpenAthlete instance may not have kept it. get_activity_streams gives its recorded data.`,
            );
          }
          const { token, expiresAt } = signFileLink(
            deps.config.get('JWT_SECRET_KEY'),
            { eventId, grantId: ctx.principal.grantId },
          );
          return {
            eventId,
            format: file.format,
            sizeBytes: file.size,
            sha256: file.sha256,
            url: `${mcpUrls(deps.config).resource}/files/${token}`,
            expiresAt: expiresAt.toISOString(),
          };
        }),
    );
  }

  registerTool(
    server,
    'get_activities',
    {
      title: 'Activity history',
      description:
        'Done activities between two dates (at most a year), newest first, with their metrics and load: use it to judge training history and trends over months.',
      inputSchema: {
        athleteId: athleteIdInput,
        from: localDate(),
        to: localDate(),
        sport: z.nativeEnum(SportType).optional().describe('Only this sport'),
        limit: z.number().int().min(1).max(300).default(150),
      },
      outputSchema: activitiesOutput,
      annotations: READ_ONLY,
    },
    ({ athleteId, from, to, sport, limit }) =>
      run(activitiesOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        const { start, end } = localRange(from, to, scope.timeZone, 366);
        const ability = await deps.abilities.getFor({ user: ctx.user });
        const where: Prisma.EventWhereInput = {
          AND: [
            accessibleBy(ability, 'read').Event,
            { athleteId: scope.athleteId, type: 'ACTIVITY' },
            { startDate: { gte: start, lte: end } },
            ...(sport ? [{ activity: { sport } }] : []),
          ],
        };
        const [count, events] = await Promise.all([
          prisma.event.count({ where }),
          prisma.event.findMany({
            where,
            include: CALENDAR_INCLUDE,
            orderBy: { startDate: 'desc' },
            take: limit,
          }),
        ]);
        return {
          athleteId: scope.athleteId,
          from,
          to,
          count,
          truncated: count > events.length,
          activities: events.map((event) =>
            toCalendarItem(event, scope.timeZone, scope.today, new Map(), {
              withDescription: false,
            }),
          ),
        };
      }),
  );

  registerTool(
    server,
    'list_workout_templates',
    {
      title: 'Workout library',
      description: `The user's saved session templates, and those of the clubs they coach in, with their structured workouts: reuse them when planning${ctx.mentionsWriteTools ? ', by passing their workoutSteps to plan_sessions' : ''}.`,
      inputSchema: {
        search: z.string().max(100).optional().describe('Part of the name'),
      },
      outputSchema: templatesOutput,
      annotations: READ_ONLY,
    },
    ({ search }) =>
      run(templatesOutput, async () => {
        // Club libraries are for their staff only (template-library.ts)
        const clubIds = (ctx.user.clubMemberships ?? [])
          .filter((member) => isClubStaff(member.role))
          .map((member) => member.clubId);
        const templates = await prisma.eventTemplate.findMany({
          where: {
            OR: [
              libraryWhere(ctx.user.userId, null),
              ...(clubIds.length ? [{ clubId: { in: clubIds } }] : []),
            ],
            ...(search && {
              event: { name: { contains: search, mode: 'insensitive' } },
            }),
          },
          include: {
            event: { include: CALENDAR_INCLUDE },
            folder: true,
            club: { select: { name: true } },
          },
          orderBy: { event: { name: 'asc' } },
          take: 100,
        });
        const own = ctx.user.athlete?.athleteId;
        const zoneNames = own ? await zoneNamesOf(deps, own) : new Map();
        return {
          templates: templates.map((template) => {
            const workoutSteps = workoutOf(template.event, zoneNames);
            return {
              // Dates mean nothing on a template: the output drops them
              ...toCalendarItem(template.event, 'UTC', '', zoneNames),
              templateId: template.eventTemplateId,
              ...(template.folder && { folder: template.folder.name }),
              ...(template.club && { club: template.club.name }),
              ...(workoutSteps && { workoutSteps }),
            };
          }),
        };
      }),
  );
};
