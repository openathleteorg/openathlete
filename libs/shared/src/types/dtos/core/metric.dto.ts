import { z } from 'zod';

import { METRIC_TYPE } from '../../misc';

export const createMetricDtoSchema = z.object({
  type: z.nativeEnum(METRIC_TYPE),
  date: z.coerce.date(),
  value: z.coerce.number().positive('Value must be positive'),
  notes: z.string().optional(),
});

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
