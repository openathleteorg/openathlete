import { z } from 'zod';

import {
  ConnectorProvider,
  Cycle,
  Equipment,
  MetricType,
  Prisma,
} from '@openathlete/database';
import {
  SPORT_TYPE,
  competitionLinksSchema,
  cycleColorName,
  getSportConfig,
  paceDistanceMeters,
} from '@openathlete/shared';

import { formatZoned, zonedClock } from 'src/common/utils/time-zone';

import { Workout, fromStoredWorkout, summarizeWorkout } from './workout-format';

/**
 * How events read for agents: local dates and times, readable units, the
 * planned session and what was done side by side. Kept compact, since an
 * agent planning a season reads hundreds of them.
 */

export const EVENT_KINDS = {
  TRAINING: 'training',
  COMPETITION: 'race',
  NOTE: 'note',
  ACTIVITY: 'activity',
  QUESTIONNAIRE: 'questionnaire',
} as const;
export type EventKind = (typeof EVENT_KINDS)[keyof typeof EVENT_KINDS];
export const EVENT_TYPE_OF_KIND = {
  training: 'TRAINING',
  race: 'COMPETITION',
  note: 'NOTE',
  activity: 'ACTIVITY',
  questionnaire: 'QUESTIONNAIRE',
} as const;

export const WORKOUT_STEPS_INCLUDE = {
  steps: {
    include: {
      targets: true,
      repeatBlock: {
        include: {
          childSteps: {
            include: { targets: true },
            orderBy: { orderIndex: 'asc' as const },
          },
        },
      },
    },
    orderBy: { orderIndex: 'asc' as const },
  },
} satisfies Prisma.WorkoutInclude;

const ACTIVITY_SELECT = {
  eventActivityId: true,
  sport: true,
  distance: true,
  movingTime: true,
  elevationGain: true,
  averageSpeed: true,
  averageHeartrate: true,
  maxHeartrate: true,
  averageWatts: true,
  weightedAverageWatts: true,
  averageCadence: true,
  rpe: true,
  isRace: true,
  description: true,
  provider: true,
  deviceName: true,
  // The load the app charts: TRIMP
  trainingLoadEntries: {
    where: { calculation: { type: 'TRIMP' } },
    select: { value: true },
  },
  relatedTraining: { select: { eventId: true } },
  relatedCompetition: { select: { eventId: true } },
} satisfies Prisma.EventActivitySelect;

export const CALENDAR_INCLUDE = {
  training: {
    include: {
      workout: { include: WORKOUT_STEPS_INCLUDE },
      relatedActivity: { select: { eventId: true, movingTime: true } },
    },
  },
  competition: {
    include: {
      relatedActivity: { select: { eventId: true, movingTime: true } },
    },
  },
  note: true,
  questionnaire: { select: { answeredAt: true } },
  activity: { select: ACTIVITY_SELECT },
} satisfies Prisma.EventInclude;

export type CalendarEvent = Prisma.EventGetPayload<{
  include: typeof CALENDAR_INCLUDE;
}>;

// A fresh schema per field: a shared instance becomes a relative $ref in the
// JSON schema, which some MCP clients do not resolve
const optionalNumber = () => z.number().optional();

export const calendarItemSchema = () =>
  z.object({
    eventId: z.number(),
    type: z.enum(['training', 'race', 'note', 'activity', 'questionnaire']),
    name: z.string(),
    date: z.string().describe('Local date'),
    start: z.string().describe('Local start time with UTC offset'),
    sport: z.string().optional(),
    description: z.string().optional(),
    plannedMinutes: optionalNumber(),
    plannedKm: optionalNumber(),
    plannedElevationM: optionalNumber(),
    plannedRpe: optionalNumber().describe('Intended effort, 1-10'),
    estimatedLoad: optionalNumber().describe('Planned load (TRIMP)'),
    workout: z.string().optional().describe('Structured workout, in one line'),
    priority: z.enum(['A', 'B', 'C']).optional(),
    location: z.string().optional().describe('Races: where it takes place'),
    links: z
      .array(z.object({ label: z.string(), url: z.string() }))
      .optional()
      .describe("Races: the race's pages (website, registration...)"),
    repeats: z
      .boolean()
      .optional()
      .describe('One occurrence of a repeated session (see scope on updates)'),
    status: z
      .enum(['done', 'missed', 'planned'])
      .optional()
      .describe(
        'Planned sessions: done (an activity is linked, or the athlete marked it done without a recording), missed or planned. Questionnaires: done once the athlete answered',
      ),
    doneActivityId: optionalNumber().describe('eventId of the activity done'),
    doneWithoutRecording: z
      .object({
        minutes: optionalNumber(),
        rpe: optionalNumber().describe('1-10'),
        note: z.string().optional(),
      })
      .optional()
      .describe(
        'Marked done by the athlete with no activity: what they reported, and no pace, heart rate or load',
      ),
    completion: optionalNumber().describe('Done moving time / planned time, %'),
    movingMinutes: optionalNumber(),
    distanceKm: optionalNumber(),
    elevationGainM: optionalNumber(),
    avgHeartRate: optionalNumber(),
    maxHeartRate: optionalNumber(),
    avgPower: optionalNumber(),
    normalizedPower: optionalNumber(),
    avgCadence: optionalNumber(),
    avgPace: z
      .string()
      .optional()
      .describe('e.g. 4:35/km, or 1:52/100m swimming'),
    avgSpeedKmh: optionalNumber(),
    rpe: optionalNumber().describe('Perceived effort, 1-10'),
    load: optionalNumber().describe('Training load of the activity (TRIMP)'),
    isRace: z.boolean().optional(),
    source: z
      .string()
      .optional()
      .describe(
        'Where the activity was recorded, e.g. "Garmin Forerunner 965"',
      ),
    attribution: z
      .string()
      .optional()
      .describe(
        "The source's attribution notice, present on Garmin-sourced activities",
      ),
    plannedSessionId: optionalNumber().describe(
      'eventId of the planned session it fulfils',
    ),
  });
export type CalendarItem = z.infer<ReturnType<typeof calendarItemSchema>>;

const round = (value: number, digits = 0) =>
  Math.round(value * 10 ** digits) / 10 ** digits;

/**
 * The distance a pace counts for a sport (1000 m, 100 m swimming, 500 m
 * rowing), or null where the sport reads a speed
 */
export function paceMeters(sport: string): number | null {
  const config = getSportConfig(sport as SPORT_TYPE);
  // Swimmers count per 100 m, rowers per 500 m
  return config?.speedLabel === 'pace'
    ? paceDistanceMeters(config.speedUnit)
    : null;
}

/** A pace for foot and swim sports, a speed otherwise */
export function speedFields(sport: string, metersPerSecond: number) {
  if (!metersPerSecond || metersPerSecond <= 0) return {};
  const meters = paceMeters(sport);
  if (meters) {
    const seconds = Math.round(meters / metersPerSecond);
    return {
      avgPace: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}/${meters === 1000 ? 'km' : `${meters}m`}`,
    };
  }
  return { avgSpeedKmh: round(metersPerSecond * 3.6, 1) };
}

export const GARMIN_ATTRIBUTION =
  'Insights derived in part from Garmin device-sourced data';

/**
 * Garmin's attribution, which its data keeps when shared through an API:
 * "Garmin [device model]", or "Garmin" when the model is unknown
 */
export function activitySource(
  provider: ConnectorProvider | null,
  deviceName: string | null,
): string | undefined {
  if (provider !== 'GARMIN') return undefined;
  return deviceName ? `Garmin ${deviceName}` : 'Garmin';
}

/** RPE is stored 0-1, read 1-10 */
export const rpeOutOfTen = (value: number | null | undefined) =>
  value === null || value === undefined ? undefined : round(value * 10, 1);

const definedOnly = <T extends Record<string, unknown>>(object: T) =>
  Object.fromEntries(
    Object.entries(object).filter(
      ([, value]) => value !== undefined && value !== null && value !== '',
    ),
  ) as Partial<T>;

export function toCalendarItem(
  event: CalendarEvent,
  timeZone: string,
  today: string,
  zoneNames: Map<number, string>,
  { withDescription = true } = {},
): CalendarItem {
  const date = zonedClock(event.startDate, timeZone).date;
  const base = {
    eventId: event.eventId,
    type: EVENT_KINDS[event.type],
    name: event.name,
    date,
    start: formatZoned(event.startDate, timeZone),
  };

  const planned = event.training ?? event.competition;
  if (planned) {
    const workoutSteps = event.training?.workout?.steps ?? [];
    const done = planned.relatedActivity;
    // A linked activity takes precedence over a done mark
    const marked = !done && event.training?.doneAt ? event.training : null;
    return {
      ...base,
      ...definedOnly({
        sport: planned.sport,
        description: withDescription ? planned.description : undefined,
        plannedMinutes: planned.goalDuration
          ? round(planned.goalDuration / 60)
          : undefined,
        plannedKm: planned.goalDistance
          ? round(planned.goalDistance / 1000, 2)
          : undefined,
        plannedElevationM: planned.goalElevationGain ?? undefined,
        plannedRpe: rpeOutOfTen(planned.goalRpe),
        estimatedLoad:
          event.training?.estimatedLoad != null
            ? round(event.training.estimatedLoad)
            : undefined,
        workout: workoutSteps.length
          ? summarizeWorkout(fromStoredWorkout(workoutSteps, zoneNames))
          : undefined,
        priority: event.competition?.priority ?? undefined,
        location: event.competition?.locationName ?? undefined,
        links: raceLinks(event.competition?.links),
        repeats: event.seriesId ? true : undefined,
        status: done || marked ? 'done' : date < today ? 'missed' : 'planned',
        doneActivityId: done?.eventId,
        doneWithoutRecording: marked
          ? definedOnly({
              minutes: marked.doneDuration
                ? round(marked.doneDuration / 60)
                : undefined,
              rpe: rpeOutOfTen(marked.doneRpe),
              note: marked.doneNote ?? undefined,
            })
          : undefined,
        completion:
          done && planned.goalDuration
            ? round((done.movingTime / planned.goalDuration) * 100)
            : undefined,
      }),
    } as CalendarItem;
  }

  if (event.note) {
    return {
      ...base,
      ...definedOnly({ description: event.note.description }),
    } as CalendarItem;
  }

  // The answers are the coach's to read in the app, not the agent's
  if (event.questionnaire) {
    return {
      ...base,
      ...definedOnly({
        repeats: event.seriesId ? true : undefined,
        status: event.questionnaire.answeredAt
          ? 'done'
          : date < today
            ? 'missed'
            : 'planned',
      }),
    } as CalendarItem;
  }

  const activity = event.activity;
  if (activity) {
    const load = activity.trainingLoadEntries.reduce(
      (sum, entry) => sum + entry.value,
      0,
    );
    return {
      ...base,
      ...definedOnly({
        sport: activity.sport,
        description: withDescription ? activity.description : undefined,
        movingMinutes: round(activity.movingTime / 60),
        distanceKm: activity.distance
          ? round(activity.distance / 1000, 2)
          : undefined,
        elevationGainM: activity.elevationGain
          ? round(activity.elevationGain)
          : undefined,
        avgHeartRate: activity.averageHeartrate
          ? round(activity.averageHeartrate)
          : undefined,
        maxHeartRate: activity.maxHeartrate
          ? round(activity.maxHeartrate)
          : undefined,
        avgPower: activity.averageWatts
          ? round(activity.averageWatts)
          : undefined,
        normalizedPower: activity.weightedAverageWatts
          ? round(activity.weightedAverageWatts)
          : undefined,
        avgCadence: activity.averageCadence
          ? round(activity.averageCadence)
          : undefined,
        ...speedFields(activity.sport, activity.averageSpeed),
        rpe: rpeOutOfTen(activity.rpe),
        load: activity.trainingLoadEntries.length ? round(load) : undefined,
        isRace: activity.isRace || undefined,
        source: activitySource(activity.provider, activity.deviceName),
        attribution:
          activity.provider === 'GARMIN' ? GARMIN_ATTRIBUTION : undefined,
        plannedSessionId:
          activity.relatedTraining?.eventId ??
          activity.relatedCompetition?.eventId,
      }),
    } as CalendarItem;
  }
  return base;
}

/** The workout of a training event, in the agent format */
export function workoutOf(
  event: CalendarEvent,
  zoneNames: Map<number, string>,
): Workout | undefined {
  const steps = event.training?.workout?.steps;
  return steps?.length ? fromStoredWorkout(steps, zoneNames) : undefined;
}

export const PERIOD_KINDS = [
  'training',
  'travel',
  'illness',
  'injury',
  'unavailable',
] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number];
type PeriodKinds = readonly [PeriodKind, ...PeriodKind[]];

/** Without health data, an illness or an injury is only a time off */
const HEALTH_FREE_PERIOD_KINDS: PeriodKinds = [
  'training',
  'travel',
  'unavailable',
];

/** The kinds of periods an agent reads and writes */
export const periodKinds = (healthFree: boolean): PeriodKinds =>
  healthFree ? HEALTH_FREE_PERIOD_KINDS : PERIOD_KINDS;

export const periodSchema = (healthFree: boolean) =>
  z.object({
    periodId: z.number(),
    name: healthFree ? z.string().optional() : z.string(),
    kind: z.enum(periodKinds(healthFree)),
    startDate: z.string(),
    endDate: z.string(),
    color: z.string().describe('Palette name, or hex when set outside it'),
    allowedSports: z
      .array(z.nativeEnum(SPORT_TYPE))
      .optional()
      .describe(
        'The only sports possible during a period without training; absent: none',
      ),
    description: z.string().optional(),
  });

/**
 * A period as agents read it. Without health data, an illness or an injury
 * reads as a time off, without the name and description that tell which. The
 * sports still possible stay: planning needs them, and they name no ailment.
 */
export function toPeriod(
  period: Cycle,
  day: (instant: Date) => string,
  healthFree: boolean,
) {
  const kind = period.kind.toLowerCase() as PeriodKind;
  const hidden = healthFree && (kind === 'illness' || kind === 'injury');
  return {
    periodId: period.cycleId,
    ...(!hidden && { name: period.name }),
    kind: hidden ? ('unavailable' as const) : kind,
    startDate: day(period.startDate),
    endDate: day(period.endDate),
    color: cycleColorName(period.color),
    ...(period.allowedSports.length > 0 && {
      allowedSports: period.allowedSports as SPORT_TYPE[],
    }),
    ...(!hidden && period.description && { description: period.description }),
  };
}

/**
 * Metrics that are medical rather than training data: the Hooper index
 * scores soreness, blood pressure and blood oxygen are clinical readings,
 * and a skin temperature deviation flags a fever
 */
export const HEALTH_METRICS: string[] = [
  'HOOPER_INDEX',
  'BLOOD_PRESSURE_SYSTOLIC',
  'BLOOD_PRESSURE_DIASTOLIC',
  'BLOOD_PRESSURE_PULSE',
  'PULSE_OX_AVG',
  'PULSE_OX_MIN',
  'SLEEP_SPO2_AVG',
  'SNAPSHOT_SPO2_AVG',
  'SKIN_TEMP_DEVIATION',
];

/** The metric types an agent may name; without health data, not those */
export const metricTypeInput = (healthFree: boolean) =>
  z.enum(
    Object.values(MetricType).filter(
      (type) => !healthFree || !HEALTH_METRICS.includes(type),
    ) as [MetricType, ...MetricType[]],
  );

/** A race's links as stored, none when empty or unreadable */
function raceLinks(stored: Prisma.JsonValue | undefined) {
  const links = competitionLinksSchema.safeParse(stored ?? []);
  return links.success && links.data.length ? links.data : undefined;
}

export const equipmentItemSchema = () =>
  z.object({
    equipmentId: z.number(),
    name: z.string(),
    type: z.enum(['SHOE', 'BIKE', 'CHAIN', 'CASSETTE']),
    sports: z.array(z.string()),
    isDefault: z
      .boolean()
      .describe('Attached to new activities of its sports automatically'),
    retired: z
      .boolean()
      .describe('No longer used: never attached to new activities'),
    totalKm: z
      .number()
      .describe('Distance of every activity it is attached to'),
    periodKm: optionalNumber().describe('Distance between from and to'),
    periodActivities: optionalNumber().describe(
      'Activities between from and to',
    ),
  });

/** A piece of gear as agents read it; distances in meters become km */
export function toEquipmentItem(
  equipment: Equipment,
  period?: { distance: number; activities: number },
) {
  return {
    equipmentId: equipment.equipmentId,
    name: equipment.name,
    type: equipment.type,
    sports: equipment.sports,
    isDefault: equipment.isDefault,
    retired: equipment.retiredAt !== null,
    totalKm: round(equipment.totalDistance / 1000, 2),
    ...(period && {
      periodKm: round(period.distance / 1000, 2),
      periodActivities: period.activities,
    }),
  };
}
