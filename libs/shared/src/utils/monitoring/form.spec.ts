import { describe, expect, it } from 'vitest';

import {
  acuteChronicRatio,
  formZone,
  painOutOf10,
  painScoreFromOutOf10,
} from './form';

describe('acute:chronic ratio', () => {
  it('divides fatigue by fitness, rounded to two decimals', () => {
    expect(acuteChronicRatio(50, 40)).toBe(1.25);
    expect(acuteChronicRatio(10, 30)).toBe(0.33);
  });

  it.each([
    [10, 0],
    [10, -5],
    [Number.NaN, 40],
    [10, Number.POSITIVE_INFINITY],
  ])('has no ratio for ATL %s over CTL %s', (atl, ctl) => {
    expect(acuteChronicRatio(atl, ctl)).toBeNull();
  });
});

describe('form zone', () => {
  it.each([
    [-20.1, 'fatigue'],
    [-20, 'balanced'],
    [0, 'balanced'],
    [25, 'balanced'],
    [25.1, 'fresh'],
  ] as const)('%s reads %s', (tsb, zone) => {
    expect(formZone(tsb)).toBe(zone);
  });
});

describe('pain score', () => {
  // The injury agent and the API store pain from 0 to 1: a 6/10 is 0.6
  it.each([
    [0, 0],
    [0.04, 0],
    [0.6, 6],
    [0.25, 3],
    [1, 10],
    [1.4, 10],
    [-0.2, 0],
  ])('%s reads %s/10', (stored, shown) => {
    expect(painOutOf10(stored)).toBe(shown);
  });
});

describe('pain score given out of 10', () => {
  // What the athlete types and the injury tools take, as the table stores it
  it.each([
    [0, 0],
    [3, 0.3],
    [4, 0.4],
    [7, 0.7],
    [10, 1],
  ])('%s/10 stores as %s', (outOfTen, stored) => {
    expect(painScoreFromOutOf10(outOfTen)).toBeCloseTo(stored, 10);
  });

  it('is the way back from painOutOf10', () => {
    for (let outOfTen = 0; outOfTen <= 10; outOfTen += 1) {
      expect(painOutOf10(painScoreFromOutOf10(outOfTen))).toBe(outOfTen);
    }
  });

  it('clamps a value outside the scale', () => {
    expect(painScoreFromOutOf10(12)).toBe(1);
    expect(painScoreFromOutOf10(-3)).toBe(0);
  });
});
