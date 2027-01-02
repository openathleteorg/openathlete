import { z } from 'zod';

import { SportType, TrainingLoadCalculationType } from '@openathlete/database';
import { metricUnitMap } from '@openathlete/shared';

import {
  addDaysToDateKey,
  startOfZonedDay,
  zonedClock,
} from 'src/common/utils/time-zone';
import { groupZoneSets } from 'src/modules/core/helpers/zone-sets';

import { ToolContext, athleteIdInput, run } from '../context';
import { daysBetween } from '../dates';
import { injuriesSchema, toInjury } from '../injuries';
import { HEALTH_METRICS, periodSchema, toPeriod } from '../presenters';
import { READ_ONLY, ToolRegistrar, registerTool } from './deps';

const round = (value: number, digits = 0) =>
  Math.round(value * 10 ** digits) / 10 ** digits;

/** Pace zones are stored in decimal minutes per km: 4.5 is 4:30 */
const decimalPace = (minutes: number) => {
  const seconds = Math.round(minutes * 60);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

const ALL_SPORTS = Object.values(SportType);
/** Sports only matter when they narrow a zone: most zones cover them all */
const narrowedSports = (sports: SportType[]) =>
  ALL_SPORTS.every((sport) => sports.includes(sport)) ? [] : sports;

const ZONE_UNITS = { HEARTRATE: 'bpm', POWER: 'W', PACE: 'min/km' } as const;

const baseContextOutput = z.object({
  athlete: z.object({
    athleteId: z.number(),
    name: z.string(),
    gender: z.string().optional(),
    timeZone: z.string(),
    today: z.string().describe("Today's date in the athlete's time zone"),
    weekday: z.string(),
    isYou: z.boolean(),
    practicedSports: z
      .array(z.string())
      .optional()
      .describe('Sports the athlete said they practise'),
    trainingGoal: z
      .enum(['RACE', 'PROGRESS', 'RESTART', 'FOLLOW_COACH'])
      .optional()
      .describe('What the athlete came for, as they said at sign-up'),
    weeklyTrainingHours: z
      .enum(['UNDER_3', 'FROM_3_TO_6', 'FROM_6_TO_10', 'OVER_10'])
      .optional()
      .describe('Time the athlete said they can train each week'),
  }),
  access: z.object({
    scopes: z.array(z.string()),
    canWrite: z.boolean(),
  }),
  metrics: z
    .array(
      z.object({
        type: z.string(),
        value: z.number(),
        unit: z.string(),
        date: z.string(),
      }),
    )
    .describe('Latest value of each metric'),
  zones: z.array(
    z.object({
      zoneId: z.number().describe('Use as zoneId in workout targets'),
      type: z.enum(['HEARTRATE', 'POWER', 'PACE']),
      index: z.number(),
      name: z.string(),
      description: z.string().optional(),
      unit: z.string(),
      ranges: z.array(
        z.object({
          min: z.union([z.number(), z.string()]),
          max: z.union([z.number(), z.string()]),
          sports: z
            .array(z.string())
            .optional()
            // Shared with the ChatGPT profile: its definitions stay as they are
            // while OpenAI reviews the plugin
            .describe('Omitted: every sport'),
        }),
      ),
    }),
  ),
  form: z
    .object({
      fitness: z
        .number()
        .describe('CTL, load decayed over a 42-day time constant'),
      fatigue: z
        .number()
        .describe('ATL, load decayed over a 7-day time constant'),
      form: z.number().describe('TSB = fitness - fatigue'),
      status: z.string(),
      recommendedWeeklyLoad: z.object({ min: z.number(), max: z.number() }),
    })
    .optional(),
  last28Days: z.object({
    activities: z.number(),
    hours: z.number(),
    bySport: z.array(
      z.object({
        sport: z.string(),
        activities: z.number(),
        hours: z.number(),
        km: z.number(),
      }),
    ),
  }),
  upcomingRaces: z.array(
    z.object({
      eventId: z.number(),
      name: z.string(),
      date: z.string(),
      daysToGo: z.number(),
      sport: z.string(),
      priority: z.enum(['A', 'B', 'C']).optional(),
      distanceKm: z.number().optional(),
      goalMinutes: z.number().optional(),
    }),
  ),
  devices: z.array(z.string()).describe('Connected device platforms'),
});

/** Without health data: no injuries, and illness or injury periods read as time off */
const contextOutput = ({
  healthFree,
  mentionsWriteTools,
}: Pick<ToolContext, 'healthFree' | 'mentionsWriteTools'>) => {
  const output = baseContextOutput.extend({
    periods: z
      .array(periodSchema(healthFree))
      .describe(
        'Current and coming periods: blocks, and times without training',
      ),
  });
  return healthFree
    ? output
    : output.extend({ injuries: injuriesSchema(mentionsWriteTools) });
};

const listAthletesOutput = z.object({
  athletes: z.array(
    z.object({
      athleteId: z.number(),
      name: z.string(),
      isYou: z.boolean(),
    }),
  ),
});

// Not in the ChatGPT profile, whose tools stay as reviewed by OpenAI
const listAthletesWithAccessOutput = z.object({
  athletes: z.array(
    listAthletesOutput.shape.athletes.element.extend({
      aiAccess: z
        .boolean()
        .describe('false: you coach them, but their data is not available'),
      reason: z.string().optional().describe('Why, when aiAccess is false'),
    }),
  ),
});

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export const registerAthleteTools: ToolRegistrar = (server, ctx, deps) => {
  const athletesOutput = ctx.healthFree
    ? listAthletesOutput
    : listAthletesWithAccessOutput;
  const context = contextOutput(ctx);

  registerTool(
    server,
    'get_athlete_context',
    {
      title: 'Athlete context',
      description: ctx.healthFree
        ? "Start here. Everything needed to plan for the athlete in one call: today's date and time zone, latest metrics (HR max and rest, VMA, FTP, weight...), training zones with their ids, current fitness, fatigue and form, the last 4 weeks of training, coming races and periods without training."
        : "Start here. Everything needed to plan for the athlete in one call: today's date and time zone, latest metrics (HR max and rest, VMA, FTP, weight...), training zones with their ids, current fitness, fatigue and form, the last 4 weeks of training, coming races, periods without training (travel, illness, injury) and reported injuries.",
      inputSchema: {
        athleteId: athleteIdInput,
        // Without health data the profile carries no injury to resolve
        ...(!ctx.healthFree && {
          includeResolved: z
            .boolean()
            .optional()
            .describe(
              'Also return injuries whose status is RESOLVED, up to 20 instead of the 10 open ones: use it to read the history of a closed injury',
            ),
        }),
      },
      outputSchema: context,
      annotations: READ_ONLY,
    },
    ({ athleteId, includeResolved }) =>
      run(context, async () => {
        const scope = await ctx.athlete(athleteId);
        const id = scope.athleteId;
        const now = new Date();
        const todayStart = startOfZonedDay(scope.today, scope.timeZone);
        const since = startOfZonedDay(
          addDaysToDateKey(scope.today, -27),
          scope.timeZone,
        );

        const [
          profile,
          zones,
          latest,
          form,
          recent,
          races,
          periods,
          injuries,
          devices,
        ] = await Promise.all([
          deps.prisma.athlete.findUniqueOrThrow({
            where: { athleteId: id },
            select: {
              user: {
                select: {
                  gender: true,
                  practicedSports: true,
                  trainingGoal: true,
                  weeklyTrainingHours: true,
                },
              },
            },
          }),
          deps.prisma.trainingZone.findMany({
            where: { athleteId: id },
            include: { values: true },
            orderBy: [{ type: 'asc' }, { index: 'asc' }],
          }),
          deps.metrics.getLatestMetrics(ctx.user, id),
          deps.load
            .getTrainingLoadMetrics(
              ctx.user,
              TrainingLoadCalculationType.TRIMP,
              undefined,
              id,
            )
            .catch(() => null),
          deps.prisma.eventActivity.findMany({
            where: { event: { athleteId: id, startDate: { gte: since } } },
            select: { sport: true, movingTime: true, distance: true },
          }),
          deps.prisma.event.findMany({
            where: {
              athleteId: id,
              type: 'COMPETITION',
              startDate: { gte: todayStart },
            },
            include: { competition: true },
            orderBy: { startDate: 'asc' },
            take: 10,
          }),
          deps.prisma.cycle.findMany({
            where: { athleteId: id, endDate: { gte: now } },
            orderBy: { startDate: 'asc' },
            take: 12,
          }),
          ctx.healthFree
            ? []
            : deps.prisma.athleteInjury.findMany({
                where: {
                  athleteId: id,
                  ...(includeResolved ? {} : { status: { not: 'RESOLVED' } }),
                },
                orderBy: { createdAt: 'desc' },
                take: includeResolved ? 20 : 10,
              }),
          deps.prisma.providerAccount.findMany({
            where: { athleteId: id, status: 'active' },
            select: { provider: true },
          }),
        ]);
        const setCounts = new Map(
          (['HEARTRATE', 'POWER', 'PACE'] as const).map((type) => [
            type,
            groupZoneSets(zones.filter((zone) => zone.type === type)).length,
          ]),
        );

        const bySport = new Map<
          string,
          { activities: number; seconds: number; meters: number }
        >();
        for (const activity of recent) {
          const entry = bySport.get(activity.sport) ?? {
            activities: 0,
            seconds: 0,
            meters: 0,
          };
          entry.activities += 1;
          entry.seconds += activity.movingTime;
          entry.meters += activity.distance;
          bySport.set(activity.sport, entry);
        }
        const localDay = (instant: Date) =>
          zonedClock(instant, scope.timeZone).date;

        return {
          athlete: {
            athleteId: id,
            name: scope.name,
            ...(profile.user.gender && { gender: profile.user.gender }),
            timeZone: scope.timeZone,
            today: scope.today,
            weekday: WEEKDAYS[new Date(`${scope.today}T12:00:00Z`).getUTCDay()],
            isYou: scope.isSelf,
            ...(profile.user.practicedSports.length > 0 && {
              practicedSports: profile.user.practicedSports,
            }),
            ...(profile.user.trainingGoal && {
              trainingGoal: profile.user.trainingGoal,
            }),
            ...(profile.user.weeklyTrainingHours && {
              weeklyTrainingHours: profile.user.weeklyTrainingHours,
            }),
          },
          access: { scopes: ctx.principal.scopes, canWrite: ctx.can('write') },
          metrics: Object.values(latest)
            .filter(
              (metric) =>
                !ctx.healthFree || !HEALTH_METRICS.includes(metric.type),
            )
            .sort((a, b) => a.type.localeCompare(b.type))
            .map((metric) => ({
              type: metric.type,
              value: round(metric.value, 2),
              unit: metricUnitMap[metric.type] ?? '',
              // Stored by date, without a time
              date: new Date(metric.date).toISOString().slice(0, 10),
            })),
          zones: zones.map((zone) => ({
            zoneId: zone.trainingZoneId,
            type: zone.type,
            index: zone.index,
            name: zone.name,
            ...(zone.description && { description: zone.description }),
            unit: ZONE_UNITS[zone.type],
            ranges: zone.values.map((value) => ({
              min: zone.type === 'PACE' ? decimalPace(value.min) : value.min,
              max: zone.type === 'PACE' ? decimalPace(value.max) : value.max,
              ...((setCounts.get(zone.type)! > 1 ||
                narrowedSports(value.sports).length) && {
                sports: value.sports.length ? value.sports : ALL_SPORTS,
              }),
            })),
          })),
          ...(form &&
            form.trainingDays > 0 && {
              form: {
                fitness: round(form.ctl, 1),
                fatigue: round(form.atl, 1),
                form: round(form.tsb, 1),
                status: form.status,
                recommendedWeeklyLoad: {
                  min: round(form.recommendedLoadRange.min),
                  max: round(form.recommendedLoadRange.max),
                },
              },
            }),
          last28Days: {
            activities: recent.length,
            hours: round(
              recent.reduce((sum, activity) => sum + activity.movingTime, 0) /
                3600,
              1,
            ),
            bySport: [...bySport.entries()]
              .sort((a, b) => b[1].seconds - a[1].seconds)
              .map(([sport, entry]) => ({
                sport,
                activities: entry.activities,
                hours: round(entry.seconds / 3600, 1),
                km: round(entry.meters / 1000, 1),
              })),
          },
          upcomingRaces: races.map((race) => {
            const date = localDay(race.startDate);
            return {
              eventId: race.eventId,
              name: race.name,
              date,
              daysToGo: daysBetween(scope.today, date),
              sport: race.competition?.sport ?? 'OTHER',
              ...(race.competition?.priority && {
                priority: race.competition.priority,
              }),
              ...(race.competition?.goalDistance && {
                distanceKm: round(race.competition.goalDistance / 1000, 2),
              }),
              ...(race.competition?.goalDuration && {
                goalMinutes: round(race.competition.goalDuration / 60),
              }),
            };
          }),
          periods: periods.map((period) =>
            toPeriod(period, localDay, ctx.healthFree),
          ),
          ...(!ctx.healthFree && {
            injuries: injuries.map((injury) => toInjury(injury, localDay)),
          }),
          devices: [...new Set(devices.map((device) => device.provider))],
        };
      }),
  );

  registerTool(
    server,
    'list_athletes',
    {
      title: 'Athletes',
      description: ctx.healthFree
        ? 'Athletes you can work on: yourself and, for coaches, the athletes you coach. Pass their athleteId to the other tools.'
        : 'Athletes you can work on: yourself and, for coaches, the athletes you coach. Pass their athleteId to the other tools. With aiAccess false, the athlete has not allowed it: tell the user, with the reason.',
      inputSchema: {},
      outputSchema: athletesOutput,
      annotations: READ_ONLY,
    },
    () =>
      run(athletesOutput, async () => {
        const athletes = await deps.prisma.athlete.findMany({
          where: { athleteId: { in: ctx.athleteIds } },
          select: {
            athleteId: true,
            user: { select: { firstName: true, lastName: true } },
          },
        });
        const own = ctx.user.athlete?.athleteId;
        return {
          athletes: [
            ...athletes.map((athlete) => ({
              athleteId: athlete.athleteId,
              name: `${athlete.user.firstName} ${athlete.user.lastName}`.trim(),
              isYou: athlete.athleteId === own,
              aiAccess: true,
            })),
            // Without the field that says so, they would read as available
            ...(ctx.healthFree
              ? []
              : ctx.withheldAthletes.map(({ athleteId, name }) => ({
                  athleteId,
                  name,
                  isYou: false,
                  aiAccess: false,
                  reason: ctx.withheldReason([name]),
                }))),
          ].sort(
            (a, b) =>
              Number(b.isYou) - Number(a.isYou) || a.name.localeCompare(b.name),
          ),
        };
      }),
  );
};
