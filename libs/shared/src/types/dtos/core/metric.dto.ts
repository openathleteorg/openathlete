import { z } from 'zod';

import {
  ZERO_MEANS_MISSING,
  metricValueLimits,
} from '../../../utils/monitoring/metric-profile';
import { METRIC_TYPE } from '../../misc';

/** Physically possible values only: a skin temperature gap can be negative */
export const isMetricValueAllowed = (type: METRIC_TYPE, value: number) => {
  const { min, max } = metricValueLimits(type);
  return (
    Number.isFinite(value) &&
    value >= min &&
    value <= max &&
    // A 0 there means "not measured", never a value someone enters
    !(ZERO_MEANS_MISSING.has(type) && value === 0)
  );
};

/** The fields without the range check, for forms that build their own */
export const createMetricBaseSchema = z.object({
  type: z.nativeEnum(METRIC_TYPE),
  date: z.coerce.date(),
  value: z.coerce.number().finite(),
  notes: z.string().optional(),
});

export const createMetricDtoSchema = createMetricBaseSchema.refine(
  (dto) => isMetricValueAllowed(dto.type, dto.value),
  {
    message: 'Value out of range for this metric',
    path: ['value'],
  },
);

export const updateMetricDtoSchema = z.object({
  value: z.number().optional(),
  notes: z.string().optional(),
});

export type CreateMetricDto = z.infer<typeof createMetricDtoSchema>;
export type UpdateMetricDto = z.infer<typeof updateMetricDtoSchema>;

/** The daily values the iOS app reads from Apple Health. */
export const APPLE_HEALTH_METRIC_TYPES = [
  METRIC_TYPE.HR_REST,
  METRIC_TYPE.SNAPSHOT_SDNN,
  METRIC_TYPE.SLEEP_DURATION,
  METRIC_TYPE.SLEEP_REM_DURATION,
  METRIC_TYPE.SLEEP_DEEP_DURATION,
  METRIC_TYPE.SLEEP_LIGHT_DURATION,
  METRIC_TYPE.SLEEP_AWAKE_DURATION,
  METRIC_TYPE.WEIGHT,
  METRIC_TYPE.BODY_FAT,
  METRIC_TYPE.VO2MAX,
  METRIC_TYPE.DAILY_STEPS,
  METRIC_TYPE.DAILY_ACTIVE_CALORIES,
  METRIC_TYPE.RESPIRATION_RATE_AVG,
  METRIC_TYPE.PULSE_OX_AVG,
] as const;

/**
 * Daily values from Apple Health, each for a day of the athlete's calendar
 * (YYYY-MM-DD), in the units of `metricUnitMap`.
 */
export const importAppleHealthMetricsDtoSchema = z
  .object({
    metrics: z
      .array(
        z
          .object({
            type: z.enum(APPLE_HEALTH_METRIC_TYPES),
            date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            value: z.number().finite().nonnegative(),
          })
          .strict(),
      )
      .max(2000),
  })
  .strict();

export type ImportAppleHealthMetricsDto = z.infer<
  typeof importAppleHealthMetricsDtoSchema
>;

/**
 * A max heart rate read from the athlete's sessions, for them to confirm:
 * never saved before they do. `hrMax` is null when the sessions say too
 * little, or when the athlete already has one.
 */
export const heartRateSuggestionDtoSchema = z.object({
  hrMax: z.number().int().nullable(),
  /** Sessions with a heart rate it was read from */
  sessions: z.number().int(),
});

export type HeartRateSuggestionDto = z.infer<
  typeof heartRateSuggestionDtoSchema
>;
