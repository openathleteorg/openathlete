import type { BestRecordDto } from '../types/dtos/core/records.dto';
import { RECORD_TYPE } from '../types/misc/core/record-type.enum';

/** Distance records and the time a Riegel exponent draws from one of them */
const DISTANCES = [1000, 1500, 3000, 5000, 10000, 15000, 21097.5, 42195];
const HALF_MARATHON = 21097.5;

const riegel = (
  time: number,
  from: number,
  to: number,
  exponent: number,
): number => time * (to / from) ** exponent;

export interface CoherencePoint {
  distance: number;
  /** Seconds per kilometre: expected, between two exponents */
  fast: number;
  expected: number;
  slow: number;
  actual: number | null;
}

export function speedRecords(records: BestRecordDto[]) {
  return records.filter(
    (record) =>
      record.type === RECORD_TYPE.SPEED &&
      record.distance !== null &&
      DISTANCES.includes(record.distance),
  );
}

/** Distances the coherence can start from, shortest first: below the half */
export function coherenceAnchors(records: BestRecordDto[]): number[] {
  const speeds = speedRecords(records);
  return DISTANCES.filter(
    (distance) =>
      distance < HALF_MARATHON &&
      speeds.some((record) => record.distance === distance),
  );
}

/**
 * Each record against what `anchor` implies. Runners fade more than the usual
 * exponents say beyond the half, so the slow edge opens up to the marathon.
 */
export function recordCoherence(
  records: BestRecordDto[],
  anchor: number,
): CoherencePoint[] {
  const speeds = speedRecords(records);
  const from = speeds.find(({ distance }) => distance === anchor);
  if (!from) return [];
  const perKm = (seconds: number, metres: number) => (seconds / metres) * 1000;
  return DISTANCES.filter((distance) => distance >= anchor).map((distance) => {
    const slowExponent = distance > HALF_MARATHON ? 1.15 : 1.08;
    const time = (exponent: number) =>
      perKm(riegel(from.value, anchor, distance, exponent), distance);
    const actual = speeds.find((record) => record.distance === distance);
    return {
      distance,
      fast: time(1.04),
      expected: time(1.06),
      slow: time(slowExponent),
      actual: actual ? perKm(actual.value, distance) : null,
    };
  });
}

/** Distances in the sequence the athlete has no record for */
export function missingDistances(records: BestRecordDto[]): number[] {
  const speeds = speedRecords(records);
  return DISTANCES.filter(
    (distance) => !speeds.some((record) => record.distance === distance),
  );
}

const RACES = [5000, 10000, HALF_MARATHON, 42195];
const ANCHORS = [5000, 10000, 3000];

export interface RacePrediction {
  distance: number;
  /** Seconds, the two ends of the range */
  fast: number;
  slow: number;
  /** The Riegel exponents they come from */
  fastExponent: number;
  slowExponent: number;
}

/** The record the longer races are read from: 5 km, else 10 km, else 3 km */
export function predictionAnchor(
  records: BestRecordDto[],
): (BestRecordDto & { distance: number }) | null {
  const speeds = speedRecords(records);
  for (const distance of ANCHORS) {
    const record = speeds.find((speed) => speed.distance === distance);
    if (record) return { ...record, distance };
  }
  return null;
}

/**
 * A range for each longer race, from a best of the last year. Riegel holds up
 * to the half; on the marathon, runners fade far more than its exponent says.
 */
export function racePredictions(records: BestRecordDto[]): {
  anchor: number;
  races: RacePrediction[];
} | null {
  const anchor = predictionAnchor(records);
  if (!anchor) return null;
  const { distance: from, value: time } = anchor;
  return {
    anchor: from,
    races: RACES.filter((distance) => distance > from).map((distance) => {
      const marathon = distance > HALF_MARATHON;
      const fastExponent = marathon ? 1.07 : 1.04;
      const slowExponent = marathon ? 1.15 : 1.08;
      return {
        distance,
        fast: riegel(time, from, distance, fastExponent),
        slow: riegel(time, from, distance, slowExponent),
        fastExponent,
        slowExponent,
      };
    }),
  };
}
