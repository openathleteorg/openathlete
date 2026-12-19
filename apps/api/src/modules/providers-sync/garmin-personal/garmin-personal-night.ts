import { z } from 'zod';

import type { SleepNightSummary } from '@openathlete/shared';

import type { TimedValue } from '../../core/helpers/sleep-night';

/**
 * Sleep nights built from Garmin Personal API payloads. The official Garmin
 * connector receives nights as the Health API pushes them, stage timeline
 * included; the Personal API only gives the window, the heart-rate series of
 * the two days a night spans, the night's HRV readings and the summary
 * totals — enough for the heart-rate and HRV curves and the summary table,
 * no stage bands.
 */

const number = z.number().finite().nullable().optional();
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional();

// Garmin uses a null date and null durations for a recorded absence of sleep
// data; an off-wrist night must not become a measured night, as the daily
// mapper guards.
const sleepFields = z.object({
  calendarDate: day,
  sleepTimeSeconds: number,
  validation: z.string().optional(),
  sleepStartTimestampGMT: number,
  sleepEndTimestampGMT: number,
  sleepStartTimestampLocal: number,
  deepSleepSeconds: number,
  lightSleepSeconds: number,
  remSleepSeconds: number,
  awakeSleepSeconds: number,
  averageSpO2Value: number,
  lowestSpO2Value: number,
  highestSpO2Value: number,
  averageRespirationValue: number,
  lowestRespirationValue: number,
  highestRespirationValue: number,
  sleepScores: z
    .object({
      overall: z.object({ value: number }).optional(),
      deepPercentage: z.object({ value: number }).optional(),
      lightPercentage: z.object({ value: number }).optional(),
      remPercentage: z.object({ value: number }).optional(),
    })
    .nullable()
    .optional(),
});
// Personal dailySleep returns a flat DTO. Keep wrapped responses compatible,
// as the daily mapper does.
const sleep = z.union([
  z
    .object({ dailySleepDTO: sleepFields.nullable() })
    .transform((value) => value.dailySleepDTO),
  sleepFields.refine((value) => 'sleepTimeSeconds' in value),
]);

/** One value about every two minutes: [timestamp in ms, bpm]. */
const heartRateDay = z.object({
  calendarDate: day,
  heartRateValues: z
    .array(z.tuple([z.number(), z.number()]))
    .nullable()
    .optional(),
});

/** The night's RMSSD readings, about every five minutes. */
const hrvDay = z.object({
  hrvSummary: z
    .object({
      hrvReadings: z
        .array(
          z.object({
            hrvValue: z.number().finite().nullable().optional(),
            readingTimeGMT: z.string(),
          }),
        )
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
});

const finite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const percentage = (score: unknown): number | null =>
  finite((score as { value?: unknown } | null | undefined)?.value);

/**
 * Garmin stamps readings without a timezone designator ("…T03:52:12.0") and
 * the field says GMT — read them as GMT, never as the server's local clock.
 */
const toUnixSeconds = (stamp: string): number | null => {
  const normalized = /(?:[zZ]|[+-]\d{2}(?::?\d{2})?)$/.test(stamp)
    ? stamp
    : `${stamp}Z`;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed / 1000 : null;
};

const heartRateSamples = (payload: unknown): TimedValue[] => {
  const parsed = heartRateDay.safeParse(payload);
  if (!parsed.success) return [];
  return (parsed.data.heartRateValues ?? []).flatMap((value): TimedValue[] => {
    const [milliseconds, bpm] = value;
    if (!Number.isFinite(milliseconds) || !Number.isFinite(bpm)) return [];
    return [[milliseconds / 1000, bpm]];
  });
};

const hrvSamples = (payload: unknown): TimedValue[] => {
  const parsed = hrvDay.safeParse(payload);
  if (!parsed.success) return [];
  return (parsed.data.hrvSummary?.hrvReadings ?? []).flatMap(
    (reading): TimedValue[] => {
      const time = toUnixSeconds(reading.readingTimeGMT);
      const value = finite(reading.hrvValue);
      if (time === null || value === null) return [];
      return [[time, value]];
    },
  );
};

export interface PersonalNightInput {
  /** The synced day — the local day of waking up the night belongs to */
  day: string;
  /** The day's `/sleep-service/sleep/dailySleep` payload */
  sleep: unknown;
  /** The day's own heart-rate series (the morning part of the night) */
  heartRate: unknown;
  /** The previous day's series (the evening part); null when unfetchable */
  previousHeartRate: unknown;
  /** The day's `/hrv-service/hrv/{date}` payload */
  hrv: unknown;
}

export interface PersonalNight {
  day: string;
  startAt: Date;
  endAt: Date;
  utcOffsetMinutes: number;
  /** Absolute unix seconds — buildSleepNight clips them to the night */
  heartRate: TimedValue[];
  hrv: TimedValue[];
  summary: SleepNightSummary;
}

/**
 * The night of `day`, or null when Garmin has no usable sleep for it: absent,
 * empty, off-wrist, or missing timestamps. No stage timeline comes from this
 * API, so the night carries none — the summary holds the totals instead.
 */
export function buildPersonalNight(
  input: PersonalNightInput,
): PersonalNight | null {
  const parsed = sleep.safeParse(input.sleep);
  if (!parsed.success || !parsed.data) return null;
  const dto = parsed.data;
  // A payload Garmin sent for another day is not this night.
  if (dto.calendarDate && dto.calendarDate !== input.day) return null;
  if (!dto.sleepTimeSeconds || dto.sleepTimeSeconds <= 0) return null;
  if (dto.validation === 'OFF_WRIST') return null;

  const startAt = finite(dto.sleepStartTimestampGMT);
  const endAt = finite(dto.sleepEndTimestampGMT);
  const local = finite(dto.sleepStartTimestampLocal);
  if (startAt === null || endAt === null || local === null || endAt <= startAt)
    return null;

  const scores = dto.sleepScores;
  const summary: SleepNightSummary = {
    deepSeconds: finite(dto.deepSleepSeconds),
    lightSeconds: finite(dto.lightSleepSeconds),
    remSeconds: finite(dto.remSleepSeconds),
    awakeSeconds: finite(dto.awakeSleepSeconds),
    deepPercentage: percentage(scores?.deepPercentage),
    lightPercentage: percentage(scores?.lightPercentage),
    remPercentage: percentage(scores?.remPercentage),
    spo2Avg: finite(dto.averageSpO2Value),
    spo2Min: finite(dto.lowestSpO2Value),
    spo2Max: finite(dto.highestSpO2Value),
    respirationAvg: finite(dto.averageRespirationValue),
    respirationMin: finite(dto.lowestRespirationValue),
    respirationMax: finite(dto.highestRespirationValue),
    score: percentage(scores?.overall),
  };

  return {
    day: input.day,
    startAt: new Date(startAt),
    endAt: new Date(endAt),
    // Both stamps are the same instant in two clocks; the difference is the offset.
    utcOffsetMinutes: Math.round((local - startAt) / 60000),
    heartRate: [
      ...heartRateSamples(input.previousHeartRate),
      ...heartRateSamples(input.heartRate),
    ],
    hrv: hrvSamples(input.hrv),
    summary,
  };
}
