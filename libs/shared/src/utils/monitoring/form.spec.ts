import { describe, expect, it } from 'vitest';

import { formZone, painOutOf10 } from './form';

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
