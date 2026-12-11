import { describe, expect, it } from 'vitest';

import { isoWeekOf, isoWeekStart, monitoringWeeks } from './weekly';

describe('ISO weeks', () => {
  it('names the week by the year of its Thursday', () => {
    expect(isoWeekOf('2026-12-11')).toBe('2026-W50');
    expect(isoWeekOf('2027-01-01')).toBe('2026-W53');
    expect(isoWeekOf('2024-12-30')).toBe('2025-W01');
  });

  it('finds the Monday of a week and refuses what is not one', () => {
    expect(isoWeekStart('2026-W50')).toBe('2026-12-07');
    expect(isoWeekStart('2025-W01')).toBe('2024-12-30');
    expect(isoWeekStart('2025-W53')).toBeNull();
    expect(isoWeekStart('2026-50')).toBeNull();
  });
});

describe('monitoringWeeks', () => {
  it('sums load and averages each series per week, within the range', () => {
    const rows = monitoringWeeks({
      from: '2026-12-02',
      to: '2026-12-08',
      load: [
        { day: '2026-12-02', load: 50, ctl: 40, atl: 45, tsb: -5 },
        { day: '2026-12-06', load: 70, ctl: 41, atl: 50, tsb: -9 },
        { day: '2026-12-07', load: 30, ctl: 41, atl: 46, tsb: -5 },
      ],
      series: [
        {
          key: 'HR_REST',
          label: null,
          unit: null,
          decimals: null,
          direction: 'down',
          points: [
            { day: '2026-12-01', value: 99 },
            { day: '2026-12-03', value: 48 },
            { day: '2026-12-05', value: 52 },
          ],
          band: [],
        },
      ],
    });
    expect(rows).toEqual([
      {
        week: '2026-W49',
        start: '2026-11-30',
        load: 120,
        tsb: -9,
        values: { HR_REST: 50 },
      },
      {
        week: '2026-W50',
        start: '2026-12-07',
        load: 30,
        tsb: -5,
        values: { HR_REST: null },
      },
    ]);
  });
});
