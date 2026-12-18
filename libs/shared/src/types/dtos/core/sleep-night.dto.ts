import { z } from 'zod';

export const SLEEP_STAGES = ['DEEP', 'LIGHT', 'REM', 'AWAKE'] as const;
export type SleepStage = (typeof SLEEP_STAGES)[number];

/** [seconds since the night's start, value] */
const pointSchema = z.tuple([z.number(), z.number()]);

/**
 * One night as a device recorded it. Offsets count seconds from `startAt`;
 * `utcOffsetMinutes` gives the local clock at bedtime.
 */
export const sleepNightDtoSchema = z.object({
  /** Local day of waking up, YYYY-MM-DD */
  date: z.string(),
  source: z.string(),
  startAt: z.string(),
  endAt: z.string(),
  utcOffsetMinutes: z.number(),
  heartRate: z.array(pointSchema).nullable(),
  stages: z
    .array(z.tuple([z.number(), z.number(), z.enum(SLEEP_STAGES)]))
    .nullable(),
  hrv: z.array(pointSchema).nullable(),
  hrMin: z.number().nullable(),
  hrMinAt: z.string().nullable(),
  hrAvg: z.number().nullable(),
  hrFirstHourAvg: z.number().nullable(),
  hrCoverage: z.number().nullable(),
});
export type SleepNightDto = z.infer<typeof sleepNightDtoSchema>;

/** The night of `date`, and the nights before and after it that exist */
export const sleepNightResponseSchema = z.object({
  night: sleepNightDtoSchema.nullable(),
  previousDate: z.string().nullable(),
  nextDate: z.string().nullable(),
});
export type SleepNightResponse = z.infer<typeof sleepNightResponseSchema>;
