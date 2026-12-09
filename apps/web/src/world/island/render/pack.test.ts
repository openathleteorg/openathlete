import { describe, expect, it } from 'vitest';

import { speedOnGrade } from './pack';

describe('the other riders', () => {
  it('ride at their pace on the flat', () => {
    expect(speedOnGrade(9, 0)).toBe(9);
  });

  it('slow on the climbs, the steeper the slower', () => {
    const pace = 30 / 3.6;
    expect(speedOnGrade(pace, 0.08) * 3.6).toBeGreaterThan(12);
    expect(speedOnGrade(pace, 0.08) * 3.6).toBeLessThan(18);
    expect(speedOnGrade(pace, 0.12)).toBeLessThan(speedOnGrade(pace, 0.06));
  });

  it('go faster down, but never wildly', () => {
    expect(speedOnGrade(9, -0.04)).toBeGreaterThan(9);
    expect(speedOnGrade(12, -0.15)).toBeLessThanOrEqual(17);
  });
});
