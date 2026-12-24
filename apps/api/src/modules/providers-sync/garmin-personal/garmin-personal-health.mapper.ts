import { z } from 'zod';

import { MetricType } from '@openathlete/database';

export type PersonalHealthDataset =
  | 'sleep'
  | 'heartRate'
  | 'hrv'
  | 'bodyBattery'
  | 'daily'
  | 'maxmet'
  | 'weight'
  | 'fitnessAge';
export interface PersonalHealthMetric {
  type: MetricType;
  value: number;
}
export interface PersonalHealthMapping {
  metrics: PersonalHealthMetric[];
  invalid: boolean;
}

const number = z.number().finite().nonnegative().nullable().optional();
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional();
const sleepDto = z.object({
  // Garmin uses a null date and null durations for a recorded absence of sleep data.
  calendarDate: day.nullable(),
  sleepTimeSeconds: number,
  deepSleepSeconds: number,
  lightSleepSeconds: number,
  remSleepSeconds: number,
  awakeSleepSeconds: number,
  napTimeSeconds: number,
  averageSpO2Value: number,
  averageRespirationValue: number,
  validation: z.string().optional(),
  sleepScores: z
    .object({ overall: z.object({ value: number }).optional() })
    .nullable()
    .optional(),
});
// Personal dailySleep returns a flat DTO. Keep wrapped responses compatible,
// but do not silently accept an unrelated object as a night without data.
const sleep = z.union([
  z
    .object({ dailySleepDTO: sleepDto.nullable() })
    .transform((value) => value.dailySleepDTO),
  sleepDto.refine((value) => 'sleepTimeSeconds' in value),
]);
const heartRate = z.object({
  calendarDate: day,
  restingHeartRate: number,
});
const hrv = z.object({
  hrvSummary: z
    .object({
      calendarDate: day,
      lastNightAvg: number,
      lastNight5MinHigh: number,
    })
    .nullable()
    .optional(),
});

// Daily V2 groups fields by topic; it is not the flat Garmin Health DTO.
const measurement = z.number().finite().nullable().optional();
const topic = <T extends z.ZodRawShape>(shape: T) =>
  z.object(shape).nullable().optional();
const bodyBattery = z.array(
  z.object({
    date: z.string(),
    charged: measurement,
    drained: measurement,
    bodyBatteryValuesArray: z.array(z.array(measurement)).nullable().optional(),
  }),
);
const daily = z.object({
  data: z
    .array(
      z.object({
        calendarDate: z.string(),
        includesWellnessData: z.boolean().nullable().optional(),
        includesActivityData: z.boolean().nullable().optional(),
        movement: topic({
          steps: topic({ value: measurement, distanceInMeters: measurement }),
          floorsAscended: topic({ value: measurement }),
        }),
        calories: topic({
          burnedResting: measurement,
          burnedActive: measurement,
          burnedTotal: measurement,
        }),
        heartRate: topic({
          minValue: measurement,
          maxValue: measurement,
          restingValue: measurement,
        }),
        intensityMinutes: topic({
          moderate: measurement,
          vigorous: measurement,
        }),
        stress: topic({
          avgLevel: measurement,
          maxLevel: measurement,
          totalDurationInMillis: measurement,
          restDurationInMillis: measurement,
          activityDurationInMillis: measurement,
          lowStressDurationInMillis: measurement,
          mediumStressDurationInMillis: measurement,
          highStressDurationInMillis: measurement,
        }),
        bodyBattery: topic({
          chargedValue: measurement,
          drainedValue: measurement,
        }),
        respiration: topic({ avgValue: measurement }),
        pulseOx: topic({ avgValue: measurement, minValue: measurement }),
      }),
    )
    .nullable()
    .transform((rows) => rows ?? []),
});

// Daily VO2max estimates per sport. Garmin records them sporadically and each
// sport carries its own calendar date, so a per-day query returns that day's
// entry (generic and/or cycling) when Garmin has a fresh estimate.
const maxmet = z.array(
  z.object({
    generic: z
      .object({ calendarDate: day, vo2MaxValue: measurement })
      .nullable()
      .optional(),
    cycling: z
      .object({ calendarDate: day, vo2MaxValue: measurement })
      .nullable()
      .optional(),
  }),
);

// Garmin's weight service returns a flat array of weigh-in entries, newest
// first, each stamped with an epoch-millisecond timestamp (`timestampGMT`, with
// a `date` mirror). Weight is reported in grams. Only weight and BMI are
// mapped — the body-composition percentages come back null in every real
// response we have (no compatible scale), and nothing unproven ships; they are
// two lines to re-add once a real capture exists. Muscle and bone mass are
// intentionally NOT mapped from the Personal API either: the flat entries lack
// the explicit gram-suffixed fields the official Garmin connector relies on,
// and their units are unverifiable without a compatible scale.
const weight = z.array(
  z.object({
    calendarDate: day,
    weight: measurement,
    bmi: measurement,
    bodyFat: measurement,
    bodyWater: measurement,
    timestampGMT: z.number().nullable().optional(),
    date: z.number().nullable().optional(),
  }),
);

// The fitnessage endpoint returns the fitness age for a single calendar day
// (the date is in the path). Only fitnessAge is mapped: chronologicalAge is a
// static demographic attribute, previousFitnessAge is the prior value, and the
// components are Garmin's internal inputs (rhr/bmi already come from the
// heartRate and weight datasets). Garmin reports years as a float; the
// official Garmin connector stores an integer, so round to whole years to keep
// both sources in agreement.
const fitnessage = z.object({
  fitnessAge: number,
  lastUpdated: z.string().nullable().optional(),
});

/** A night belongs to the Garmin calendar day on which it ends, not a UTC timestamp. */
export function mapPersonalHealth(
  dataset: PersonalHealthDataset,
  payload: unknown,
  requestedDay: string,
): PersonalHealthMapping {
  if (payload === null) return { metrics: [], invalid: false };
  const metrics: PersonalHealthMetric[] = [];
  const push = (type: MetricType, value: number | null | undefined) => {
    if (value !== null && value !== undefined) metrics.push({ type, value });
  };
  const invalid = (): PersonalHealthMapping => ({ metrics: [], invalid: true });
  const sameDay = (date: string | null | undefined) =>
    !date || date === requestedDay;
  if (dataset === 'sleep') {
    const parsed = sleep.safeParse(payload);
    if (!parsed.success) return invalid();
    const dto = parsed.data;
    if (!dto) return { metrics, invalid: false };
    if (!sameDay(dto.calendarDate)) return invalid();
    // Off-wrist/empty nights must not become measured zero stages.
    if (dto.sleepTimeSeconds && dto.sleepTimeSeconds > 0) {
      push(MetricType.SLEEP_DURATION, dto.sleepTimeSeconds / 3600);
      if (dto.validation !== 'OFF_WRIST') {
        for (const [type, seconds] of [
          [MetricType.SLEEP_DEEP_DURATION, dto.deepSleepSeconds],
          [MetricType.SLEEP_LIGHT_DURATION, dto.lightSleepSeconds],
          [MetricType.SLEEP_REM_DURATION, dto.remSleepSeconds],
          [MetricType.SLEEP_AWAKE_DURATION, dto.awakeSleepSeconds],
        ] as const) {
          push(type, seconds == null ? undefined : seconds / 3600);
        }
        if (dto.napTimeSeconds != null)
          push(MetricType.NAP_DURATION, dto.napTimeSeconds / 3600);
        if (
          dto.averageSpO2Value != null &&
          dto.averageSpO2Value > 0 &&
          dto.averageSpO2Value <= 100
        )
          push(MetricType.SLEEP_SPO2_AVG, dto.averageSpO2Value);
        if (
          dto.averageRespirationValue != null &&
          dto.averageRespirationValue > 0
        )
          push(MetricType.SLEEP_RESPIRATION_AVG, dto.averageRespirationValue);
        const score = dto.sleepScores?.overall?.value;
        if (score != null && score > 0 && score <= 100)
          push(MetricType.SLEEP_SCORE, score);
      }
    }
  } else if (dataset === 'heartRate') {
    const parsed = heartRate.safeParse(payload);
    if (!parsed.success || !sameDay(parsed.data.calendarDate)) return invalid();
    if (parsed.data.restingHeartRate && parsed.data.restingHeartRate > 0)
      push(MetricType.HR_REST, parsed.data.restingHeartRate);
  } else if (dataset === 'hrv') {
    const parsed = hrv.safeParse(payload);
    if (!parsed.success) return invalid();
    const dto = parsed.data.hrvSummary;
    if (!dto) return { metrics, invalid: false };
    if (!sameDay(dto.calendarDate)) return invalid();
    if (dto.lastNightAvg && dto.lastNightAvg > 0)
      push(MetricType.HRV_LAST_NIGHT_AVG, dto.lastNightAvg);
    if (dto.lastNight5MinHigh && dto.lastNight5MinHigh > 0)
      push(MetricType.HRV_LAST_NIGHT_5MIN_HIGH, dto.lastNight5MinHigh);
  } else if (dataset === 'maxmet') {
    const parsed = maxmet.safeParse(payload);
    if (!parsed.success) return invalid();
    for (const item of parsed.data) {
      const { generic, cycling } = item;
      if (
        generic?.vo2MaxValue != null &&
        generic.vo2MaxValue > 0 &&
        sameDay(generic.calendarDate)
      )
        push(MetricType.VO2MAX, generic.vo2MaxValue);
      if (
        cycling?.vo2MaxValue != null &&
        cycling.vo2MaxValue > 0 &&
        sameDay(cycling.calendarDate)
      )
        push(MetricType.VO2MAX_CYCLING, cycling.vo2MaxValue);
    }
  }
  if (dataset === 'bodyBattery') {
    const parsed = bodyBattery.safeParse(payload);
    if (
      !parsed.success ||
      parsed.data.length > 1 ||
      parsed.data.some((row) => row.date !== requestedDay)
    )
      return invalid();
    const dto = parsed.data[0];
    if (
      dto &&
      !(
        (dto.charged ?? 0) === 0 &&
        (dto.drained ?? 0) === 0 &&
        dto.bodyBatteryValuesArray?.length === 0
      )
    ) {
      if (dto.charged != null && dto.charged >= 0)
        push(MetricType.BODY_BATTERY_CHARGED, Math.round(dto.charged));
      if (dto.drained != null && dto.drained >= 0)
        push(MetricType.BODY_BATTERY_DRAINED, Math.round(dto.drained));
    }
  }
  if (dataset === 'daily') {
    const parsed = daily.safeParse(payload);
    if (
      !parsed.success ||
      parsed.data.data.length > 1 ||
      parsed.data.data.some((row) => row.calendarDate !== requestedDay)
    )
      return invalid();
    const dto = parsed.data.data[0];
    if (
      !dto ||
      (dto.includesWellnessData === false && dto.includesActivityData === false)
    )
      return { metrics, invalid: false };
    const add = (
      type: MetricType,
      value: number | null | undefined,
      scale = 1,
      precision = 2,
    ) => {
      if (value == null || value < 0) return;
      const factor = 10 ** precision;
      push(type, Math.round((value / scale) * factor) / factor);
    };
    add(MetricType.DAILY_STEPS, dto.movement?.steps?.value, 1, 0);
    add(MetricType.DAILY_DISTANCE, dto.movement?.steps?.distanceInMeters, 1000);
    add(MetricType.DAILY_FLOORS, dto.movement?.floorsAscended?.value, 1, 0);
    add(MetricType.DAILY_CALORIES, dto.calories?.burnedTotal, 1, 0);
    add(MetricType.DAILY_ACTIVE_CALORIES, dto.calories?.burnedActive, 1, 0);
    add(MetricType.DAILY_BMR_CALORIES, dto.calories?.burnedResting, 1, 0);
    add(MetricType.DAILY_MODERATE_MINUTES, dto.intensityMinutes?.moderate);
    add(MetricType.DAILY_VIGOROUS_MINUTES, dto.intensityMinutes?.vigorous);
    if (dto.heartRate?.minValue != null && dto.heartRate.minValue > 0)
      add(MetricType.HR_MIN_DAILY, dto.heartRate.minValue, 1, 0);
    if (dto.heartRate?.maxValue != null && dto.heartRate.maxValue > 0)
      add(MetricType.HR_MAX_DAILY, dto.heartRate.maxValue, 1, 0);
    if (dto.heartRate?.restingValue != null && dto.heartRate.restingValue > 0)
      add(MetricType.HR_REST, dto.heartRate.restingValue, 1, 0);
    add(MetricType.STRESS_AVERAGE, dto.stress?.avgLevel, 1, 0);
    add(MetricType.STRESS_MAX, dto.stress?.maxLevel, 1, 0);
    for (const [type, value] of [
      [MetricType.STRESS_DURATION, dto.stress?.totalDurationInMillis],
      [MetricType.STRESS_REST_DURATION, dto.stress?.restDurationInMillis],
      [
        MetricType.STRESS_ACTIVITY_DURATION,
        dto.stress?.activityDurationInMillis,
      ],
      [MetricType.STRESS_LOW_DURATION, dto.stress?.lowStressDurationInMillis],
      [
        MetricType.STRESS_MEDIUM_DURATION,
        dto.stress?.mediumStressDurationInMillis,
      ],
      [MetricType.STRESS_HIGH_DURATION, dto.stress?.highStressDurationInMillis],
    ] as const)
      add(type, value, 60000);
    add(MetricType.BODY_BATTERY_CHARGED, dto.bodyBattery?.chargedValue, 1, 0);
    add(MetricType.BODY_BATTERY_DRAINED, dto.bodyBattery?.drainedValue, 1, 0);
    if (dto.respiration?.avgValue != null && dto.respiration.avgValue > 0)
      add(MetricType.RESPIRATION_RATE_AVG, dto.respiration.avgValue);
    if (
      dto.pulseOx?.avgValue != null &&
      dto.pulseOx.avgValue > 0 &&
      dto.pulseOx.avgValue <= 100
    )
      add(MetricType.PULSE_OX_AVG, dto.pulseOx.avgValue);
    if (
      dto.pulseOx?.minValue != null &&
      dto.pulseOx.minValue > 0 &&
      dto.pulseOx.minValue <= 100
    )
      add(MetricType.PULSE_OX_MIN, dto.pulseOx.minValue, 1, 0);
  }
  if (dataset === 'weight') {
    const parsed = weight.safeParse(payload);
    if (!parsed.success) return invalid();
    // Garmin can return several weigh-ins for one day and does NOT guarantee
    // array order (entries arrive newest-first). The official mapper keeps the
    // most recent, so select the entry with the greatest per-entry timestamp
    // (`timestampGMT`, falling back to `date`, then array order) rather than the
    // last array position.
    let latest: (typeof parsed.data)[number] | null = null;
    let latestTs = -Infinity;
    for (const item of parsed.data) {
      // Defensive leniency for a start=end range query: skip entries stamped on
      // another day (timezone/boundary artifacts) instead of failing the whole
      // day. If every entry is foreign the day maps to no metrics ('missing'),
      // which the service treats as a soft gap rather than a hard invalidation.
      if (!sameDay(item.calendarDate)) continue;
      const ts = item.timestampGMT ?? item.date ?? 0;
      if (ts > latestTs) {
        latest = item;
        latestTs = ts;
      }
    }
    if (latest) {
      if (latest.weight != null && latest.weight > 0)
        push(MetricType.WEIGHT, Math.round((latest.weight / 1000) * 100) / 100);
      if (latest.bmi != null && latest.bmi > 0)
        push(MetricType.BMI, latest.bmi);
    }
  }
  if (dataset === 'fitnessAge') {
    const parsed = fitnessage.safeParse(payload);
    if (!parsed.success) return invalid();
    const dto = parsed.data;
    // The endpoint is date-specific. Garmin recomputes the fitness age daily,
    // so `lastUpdated` is the day the value was computed — not the day the
    // athlete's profile changed. Garmin stamps its timestamps in GMT/UTC, so
    // the date portion taken here is the GMT day; in practice it matches the
    // requested day, and a rare mismatch (clock/timezone boundary) is treated
    // as no data for that day rather than a hard failure.
    const updatedDay = dto.lastUpdated ? dto.lastUpdated.slice(0, 10) : null;
    if (!sameDay(updatedDay)) return { metrics, invalid: false };
    if (dto.fitnessAge != null && dto.fitnessAge > 0)
      push(MetricType.FITNESS_AGE, Math.round(dto.fitnessAge));
  }
  return { metrics, invalid: false };
}
