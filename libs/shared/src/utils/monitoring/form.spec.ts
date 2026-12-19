import { describe, expect, it } from 'vitest';

import { acRatioZone, acuteChronicRatio, formZone, painOutOf10 } from './form';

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

  it.each([
    [0.79, 'low'],
    [0.8, 'optimal'],
    [1.3, 'optimal'],
    [1.31, 'caution'],
    [1.5, 'caution'],
    [1.51, 'high'],
  ] as const)('%s reads %s', (ratio, zone) => {
    expect(acRatioZone(ratio)).toBe(zone);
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
