import { describe, expect, it } from 'vitest';

import { monthMondays } from './month-weeks';

const days = (year: number, month: number) =>
  monthMondays(new Date(year, month, 15)).map((day) =>
    day.toLocaleDateString('en-CA'),
  );

describe('monthMondays', () => {
  it('covers the whole month, from the monday on or before the 1st', () => {
    expect(days(2026, 11)).toEqual([
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
    ]);
  });

  it('takes four weeks or six when the month needs them', () => {
    expect(days(2027, 1)).toHaveLength(4);
    expect(days(2026, 7)).toHaveLength(6);
  });
});
