import { z } from 'zod';

export const SLEEP_STAGES = ['DEEP', 'LIGHT', 'REM', 'AWAKE'] as const;
export type SleepStage = (typeof SLEEP_STAGES)[number];

/** [seconds since the night's start, value] */
const pointSchema = z.tuple([z.number(), z.number()]);

/**
 * What the source's daily summary knew of the night beyond the drawn curves:
 * stage totals with their shares, SpO2 and respiration ranges, sleep score.
 * Every field is null when the device did not record it — a missing
 * measurement is never a zero.
 */
export const sleepNightSummarySchema = z.object({
  deepSeconds: z.number().nullable(),
  lightSeconds: z.number().nullable(),
  remSeconds: z.number().nullable(),
  awakeSeconds: z.number().nullable(),
  deepPercentage: z.number().nullable(),
  lightPercentage: z.number().nullable(),
  remPercentage: z.number().nullable(),
  spo2Avg: z.number().nullable(),
  spo2Min: z.number().nullable(),
  spo2Max: z.number().nullable(),
  respirationAvg: z.number().nullable(),
  respirationMin: z.number().nullable(),
  respirationMax: z.number().nullable(),
  score: z.number().nullable(),
});
export type SleepNightSummary = z.infer<typeof sleepNightSummarySchema>;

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
  summary: sleepNightSummarySchema.nullable(),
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
