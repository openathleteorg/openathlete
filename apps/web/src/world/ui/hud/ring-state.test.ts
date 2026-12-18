import { describe, expect, it } from 'vitest';

import { ringState } from './ring-state';

describe('ringState', () => {
  const band: [number, number] = [285, 315];

  it('is full in the zone colour on target', () => {
    expect(ringState(300, band, 5)).toEqual({ empty: 0, color: 'var(--w-z5)' });
  });

  it('empties in mango below the band', () => {
    const state = ringState(270, band, 4);
    expect(state.color).toBe('var(--w-mango)');
    expect(state.empty).toBeCloseTo(15 / 45);
  });

  it('turns sun above the band and stops at 70 % empty', () => {
    expect(ringState(600, band, 7)).toEqual({
      empty: 0.7,
      color: 'var(--w-sun)',
    });
  });

  it('stays full without a target', () => {
    expect(ringState(180, null, 2)).toEqual({ empty: 0, color: 'var(--w-z2)' });
    expect(ringState(180, null, null).color).toBe('var(--w-sky)');
  });
});
