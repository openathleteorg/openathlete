import { describe, expect, it } from 'vitest';

import { periodOn } from './period-on';

describe('periodOn', () => {
  it('spans the day from its first moment to its last, in local time', () => {
    const [start, end] = periodOn(new Date(2026, 11, 13, 21, 54));
    expect(start).toEqual(new Date(2026, 11, 13, 0, 0, 0, 0));
    expect(end).toEqual(new Date(2026, 11, 13, 23, 59, 59, 999));
  });

  it('leaves the day it was given untouched', () => {
    const day = new Date(2026, 11, 13, 21, 54);
    periodOn(day);
    expect(day.getHours()).toBe(21);
  });
});
