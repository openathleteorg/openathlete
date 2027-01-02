import type { SleepStage } from '@openathlete/shared';

/** [unix seconds, value] */
export type TimedValue = [number, number];
/** [start, end, stage], unix seconds */
export type TimedStage = [number, number, SleepStage];

export interface SleepNightInput {
  startAt: Date;
  endAt: Date;
  heartRate: TimedValue[];
  /** How long each heart rate value stands for, a minute by default */
  heartRateStepSeconds?: number;
  stages?: TimedStage[] | null;
  hrv?: TimedValue[] | null;
}

export interface SleepNightSeries {
  heartRate: TimedValue[] | null;
  stages: TimedStage[] | null;
  hrv: TimedValue[] | null;
  hrMin: number | null;
  hrMinAt: Date | null;
  hrAvg: number | null;
  hrFirstHourAvg: number | null;
  hrCoverage: number | null;
}

// Below or above, a sensor glitch rather than a sleeping heart
const isHeartRate = (bpm: number) =>
  Number.isFinite(bpm) && bpm >= 25 && bpm <= 220;

const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * One value a minute at most, the minute's average: a night of 15-second
 * samples keeps under 500 points, and a lone spike weighs less on the low.
 */
export function perMinute(samples: TimedValue[]): TimedValue[] {
  const minutes = new Map<number, { sum: number; count: number }>();
  for (const [time, value] of samples) {
    if (!Number.isFinite(time) || !isHeartRate(value)) continue;
    const minute = Math.floor(time / 60) * 60;
    const bucket = minutes.get(minute) ?? { sum: 0, count: 0 };
    bucket.sum += value;
    bucket.count += 1;
    minutes.set(minute, bucket);
  }
  return [...minutes.entries()]
    .sort(([a], [b]) => a - b)
    .map(([minute, { sum, count }]) => [minute, round1(sum / count)]);
}

const average = (values: number[]) =>
  values.length
    ? round1(values.reduce((sum, value) => sum + value, 0) / values.length)
    : null;

/**
 * The night's series in offsets from its start, clipped to the night, and
 * the values the lists and trends read: lowest heart rate and when, the
 * night's and the first hour's averages.
 */
export function buildSleepNight(input: SleepNightInput): SleepNightSeries {
  const start = Math.floor(input.startAt.getTime() / 1000);
  const end = Math.ceil(input.endAt.getTime() / 1000);
  const inNight = (time: number) => time >= start && time < end;

  const heartRate = perMinute(input.heartRate).filter(([time]) =>
    inNight(time),
  );
  const stages = (input.stages ?? [])
    .map(([from, to, stage]): TimedStage => [
      Math.max(from, start) - start,
      Math.min(to, end) - start,
      stage,
    ])
    .filter(([from, to]) => to > from)
    .sort((a, b) => a[0] - b[0]);
  const hrv = (input.hrv ?? [])
    .filter(([time, value]) => inNight(time) && Number.isFinite(value))
    .sort((a, b) => a[0] - b[0])
    .map(([time, value]): TimedValue => [time - start, value]);

  let low: TimedValue | null = null;
  for (const point of heartRate) if (!low || point[1] < low[1]) low = point;

  return {
    heartRate: heartRate.length
      ? heartRate.map(([time, bpm]) => [time - start, bpm])
      : null,
    stages: stages.length ? stages : null,
    hrv: hrv.length ? hrv : null,
    hrMin: low ? Math.round(low[1]) : null,
    hrMinAt: low ? new Date(low[0] * 1000) : null,
    hrAvg: average(heartRate.map(([, bpm]) => bpm)),
    hrFirstHourAvg: average(
      heartRate.filter(([time]) => time < start + 3600).map(([, bpm]) => bpm),
    ),
    hrCoverage: heartRate.length
      ? Math.min(
          heartRate.length * (input.heartRateStepSeconds ?? 60),
          end - start,
        )
      : null,
  };
}

/** A stored series back to unix seconds */
export function absoluteSeries(startAt: Date, series: unknown): TimedValue[] {
  if (!Array.isArray(series)) return [];
  const start = Math.floor(startAt.getTime() / 1000);
  return series
    .filter(
      (point): point is TimedValue =>
        Array.isArray(point) &&
        typeof point[0] === 'number' &&
        typeof point[1] === 'number',
    )
    .map(([offset, value]) => [start + offset, value]);
}
