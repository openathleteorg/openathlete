import { describe, expect, it } from 'vitest';

import type { BestRecordDto } from '../types/dtos/core/records.dto';
import { RECORD_TYPE } from '../types/misc/core/record-type.enum';
import { estimatePmax } from './pmax-model';

const base = {
  recordId: 1,
  date: new Date(),
  eventId: null,
  activityName: null,
};
const power = (duration: number, watts: number): BestRecordDto => ({
  ...base,
  type: RECORD_TYPE.POWER,
  distance: null,
  duration,
  value: watts,
});
const heartrate = (duration: number, bpm: number): BestRecordDto => ({
  ...base,
  type: RECORD_TYPE.HEARTRATE,
  distance: null,
  duration,
  value: bpm,
});

describe('estimatePmax', () => {
  // Combined bests (CYCLING + VIRTUAL_RIDE), short durations
  const shortBests = [
    power(5, 946.4),
    power(15, 767.6),
    power(30, 580.6),
    power(60, 452.7),
  ];

  it('keeps the 5 s best as Pmax', () => {
    expect(estimatePmax(shortBests)).toBeCloseTo(946.4, 1);
  });

  it('ignores long durations (> 60 s) — Pmax is a peak, not sustained power', () => {
    const withLong = [...shortBests, power(300, 333.6), power(1200, 285)];
    expect(estimatePmax(withLong)).toBeCloseTo(946.4, 1);
  });

  it('ignores non-power records (HR)', () => {
    const mixed = [heartrate(5, 185), ...shortBests];
    expect(estimatePmax(mixed)).toBeCloseTo(946.4, 1);
  });

  it('falls back to the shortest available duration when the 5 s best is missing', () => {
    const noFive = [power(15, 738), power(30, 540.6)];
    expect(estimatePmax(noFive)).toBeCloseTo(738, 1);
  });

  it('returns null when no POWER record ≤ 60 s exists', () => {
    expect(estimatePmax([power(300, 333.6), power(1200, 285)])).toBeNull();
    expect(estimatePmax([])).toBeNull();
  });

  it('ignores values ≤ 0', () => {
    const withZero = [power(5, 0), power(15, 767.6)];
    expect(estimatePmax(withZero)).toBeCloseTo(767.6, 1);
  });
});
