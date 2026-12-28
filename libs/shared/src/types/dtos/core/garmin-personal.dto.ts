import { z } from 'zod';

import { excludedSportsSchema } from './provider-preferences.dto';

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return (
      Number.isFinite(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  });
export const garminPersonalPreferencesSchema = z
  .object({
    activities: z.boolean(),
    metrics: z.boolean().optional(),
    automatic: z.boolean(),
    /** Sports left out of the activity import; omitted keeps the current */
    excludedSports: excludedSportsSchema.optional(),
  })
  .strict();
export const connectGarminPersonalSchema = garminPersonalPreferencesSchema
  .extend({
    apiKey: z
      .string()
      .trim()
      .min(8)
      .max(4096)
      .regex(/^[^\s\r\n]+$/),
  })
  .strict();
export const garminPersonalMetricsSyncSchema = z
  .object({
    startDate: date,
    endDate: date,
  })
  .strict()
  .refine(
    ({ startDate, endDate }) => {
      const days = (Date.parse(endDate) - Date.parse(startDate)) / 86400000;
      return days >= 0 && days < 28;
    },
    { message: 'Choose up to 28 calendar days ending today or earlier' },
  );
// Activity history accepts a longer inclusive range (up to 366 calendar days).
// Wellness stays on the 28-day batch limit above and checks the last allowed
// date against the owner's timezone in the service.
export const garminPersonalSyncSchema = z
  .object({
    startDate: date,
    endDate: date,
  })
  .strict()
  .refine(
    ({ startDate, endDate }) => {
      const days = (Date.parse(endDate) - Date.parse(startDate)) / 86400000;
      return (
        days >= 0 &&
        days <= 365 &&
        endDate <= new Date().toISOString().slice(0, 10)
      );
    },
    { message: 'Choose up to 366 calendar days ending today or earlier' },
  );
export type GarminPersonalPreferences = z.infer<
  typeof garminPersonalPreferencesSchema
>;
export type ConnectGarminPersonal = z.infer<typeof connectGarminPersonalSchema>;
export type GarminPersonalSync = z.infer<typeof garminPersonalSyncSchema>;
/** Activity sync response: queued is false when an existing import prevents new work. */
export const garminPersonalSyncResponseSchema = z
  .object({ queued: z.boolean() })
  .strict();
export type GarminPersonalSyncResponse = z.infer<
  typeof garminPersonalSyncResponseSchema
>;
export const garminPersonalResultSchema = z
  .object({
    imported: z.number().int().nonnegative(),
    matched: z.number().int().nonnegative(),
    // Older persisted results predate terminal unsupported-file receipts.
    skipped: z.number().int().nonnegative().default(0),
    /** Left out by the sport filter; older results predate it */
    filtered: z.number().int().nonnegative().default(0),
    needsReview: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    pending: z.number().int().nonnegative(),
    truncated: z.boolean(),
  })
  .strict();
export const garminPersonalStatusSchema = z
  .object({
    connected: z.boolean(),
    /** Server deadline; optional for clients talking to older releases. */
    activeUntil: z.string().datetime().nullable().optional(),
    preferences: garminPersonalPreferencesSchema,
    status: z.enum([
      'disconnected',
      'idle',
      'queued',
      'running',
      'completed',
      'partial',
      'failed',
      'key_required',
    ]),
    error: z.string().nullable(),
    lastSyncedAt: z.string().datetime().nullable(),
    result: garminPersonalResultSchema.nullable(),
  })
  .strict();
export type GarminPersonalResult = z.infer<typeof garminPersonalResultSchema>;
export type GarminPersonalStatus = z.infer<typeof garminPersonalStatusSchema>;

export const garminPersonalMetricsResultSchema = z.object({
  imported: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  preserved: z.number().int().nonnegative(),
  missing: z.number().int().nonnegative(),
  warnings: z.array(
    z.enum([
      'sleep',
      'heartRate',
      'hrv',
      'bodyBattery',
      'daily',
      'maxmet',
      'weight',
      'fitnessAge',
    ]),
  ),
});
export type GarminPersonalMetricsResult = z.infer<
  typeof garminPersonalMetricsResultSchema
>;
export const garminPersonalMetricsStatusSchema = z.object({
  // Lets clients notice a repeated or automatic pull even when its counts match.
  batchId: z.string().nullable().optional(),
  recalculating: z.boolean().optional(),
  status: z.enum([
    'idle',
    'queued',
    'running',
    'completed',
    'partial',
    'failed',
  ]),
  startDate: date.nullable(),
  endDate: date.nullable(),
  days: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  error: z.string().nullable(),
  result: garminPersonalMetricsResultSchema,
  tasks: z.array(
    z.object({
      date,
      status: z.enum(['queued', 'running', 'completed', 'partial', 'failed']),
      error: z.string().nullable(),
    }),
  ),
});
export type GarminPersonalMetricsStatus = z.infer<
  typeof garminPersonalMetricsStatusSchema
>;
