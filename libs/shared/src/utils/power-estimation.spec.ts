import { describe, expect, it } from 'vitest';

import type { BestRecordDto } from '../types/dtos/core/records.dto';
import { RECORD_TYPE } from '../types/misc/core/record-type.enum';
import { powerEstimation } from './power-estimation';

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

describe('powerEstimation', () => {
  // Real-world bests from the December 2026 calibration (5', 10', 20', 30'):
  const validatedBests = [
    power(300, 316.9),
    power(600, 277),
    power(1200, 266.1),
    power(1800, 259.7),
  ];

  it('recovers an exact synthetic curve P = 250 + 22000/t', () => {
    const synthetic = [300, 600, 900, 1200, 1800].map((t) =>
      power(t, 250 + 22000 / t),
    );
    const est = powerEstimation(synthetic)!;
    expect(est.critical).toBeCloseTo(250, 6);
    expect(est.reserve).toBeCloseTo(22000, 2);
    expect(est.criticalMargin).toBeGreaterThanOrEqual(0);
    expect(est.reserveMargin).toBeGreaterThanOrEqual(0);
  });

  it('fits real 5\u201330 min bests \u2248 CP 247 W / W\u2032 \u2248 20.4 kJ (validated golden values)', () => {
    const est = powerEstimation(validatedBests)!;
    expect(est.critical).toBeCloseTo(247.3, 0);
    expect(est.reserve).toBeCloseTo(20400, -2);
  });

  it('gives honest, tight 95% intervals (CP \u00b1 ~14 W, W\u2032 \u00b1 ~7 kJ)', () => {
    const est = powerEstimation(validatedBests)!;
    // The \u00ab\u00b195 W\u00bb critique targeted 3 efforts; 4 efforts keep the interval tight.
    expect(est.criticalMargin).toBeCloseTo(13.7, 0);
    expect(est.reserveMargin).toBeCloseTo(7080, -2);
    expect(est.criticalMargin).toBeLessThan(50);
  });

  it('ignores efforts outside the 5\u201330 min window (60 s sprint, 1 h)', () => {
    const mixed = [power(60, 900), ...validatedBests, power(3600, 254.2)];
    const est = powerEstimation(mixed)!;
    expect(est.efforts.map((e) => e.seconds)).toEqual([300, 600, 1200, 1800]);
    // The fit is identical without the out-of-window efforts.
    const plain = powerEstimation(validatedBests)!;
    expect(est.critical).toBeCloseTo(plain.critical, 6);
    expect(est.reserve).toBeCloseTo(plain.reserve, 6);
  });

  it('deduplicates per duration, keeping the best value', () => {
    const dupes = [
      power(1200, 260),
      power(1200, 266.1),
      power(300, 316.9),
      power(600, 277),
      power(1800, 259.7),
    ];
    const est = powerEstimation(dupes)!;
    expect(est.efforts).toHaveLength(4);
    expect(est.efforts.find((e) => e.seconds === 1200)?.watts).toBe(266.1);
  });

  it('combines Pmax (best \u2264 60 s) without including it in the CP/W\u2032 fit', () => {
    const withShort = [power(5, 946.4), ...validatedBests];
    const est = powerEstimation(withShort)!;
    expect(est.pmax).toBeCloseTo(946.4, 1);
    // CP/W' unchanged vs without the sprint (Pmax does not move them).
    const plain = powerEstimation(validatedBests)!;
    expect(est.critical).toBeCloseTo(plain.critical, 6);
    expect(est.reserve).toBeCloseTo(plain.reserve, 6);
  });

  it('returns null pmax when no best \u2264 60 s exists', () => {
    const est = powerEstimation(validatedBests)!;
    expect(est.pmax).toBeNull();
  });

  it('returns null with fewer than MIN_FIT_EFFORTS distinct efforts', () => {
    expect(powerEstimation([power(300, 316.9), power(600, 277)])).toBeNull();
    expect(powerEstimation([])).toBeNull();
    expect(
      powerEstimation([heartrate(300, 150), heartrate(600, 155)]),
    ).toBeNull();
    // Three spread efforts still fall short of the 4-effort minimum (#378).
    expect(
      powerEstimation([power(300, 316.9), power(600, 277), power(1200, 266.1)]),
    ).toBeNull();
  });

  it('returns null when efforts are too close in duration (spread < MIN_SPREAD_RATIO)', () => {
    const clustered = [
      power(300, 310),
      power(330, 305),
      power(360, 300),
      power(390, 295),
    ];
    expect(powerEstimation(clustered)).toBeNull();
  });

  it('accepts a spread of exactly MIN_SPREAD_RATIO', () => {
    const boundary = [600, 900, 1200, 1800].map((t) =>
      power(t, 250 + 22000 / t),
    );
    const est = powerEstimation(boundary)!;
    expect(est.critical).toBeCloseTo(250, 6);
    expect(est.reserve).toBeCloseTo(22000, 2);
  });

  it('ignores non-power records and values \u2264 0', () => {
    const mixed = [
      heartrate(300, 150),
      power(300, 0),
      power(600, -5),
      ...validatedBests,
    ];
    const est = powerEstimation(mixed)!;
    expect(est.efforts.map((e) => e.seconds)).toEqual([300, 600, 1200, 1800]);
  });

  it('returns null when the fit gives non-positive CP or W\u2032', () => {
    // Power increasing with duration => negative W' (slope) => guard.
    const increasing = [
      power(300, 200),
      power(600, 250),
      power(1200, 300),
      power(1800, 350),
    ];
    expect(powerEstimation(increasing)).toBeNull();
  });
});
