import { describe, expect, it } from 'vitest';

import {
  MonotonyWeek,
  evolutionRows,
  monotonyReading,
  weekDays,
} from './monotony-data';

const week = (data: Partial<MonotonyWeek> = {}): MonotonyWeek => ({
  start: '2026-03-02',
  loads: [0, 60, 60, 60, 60, 60, 80],
  load: 380,
  monotony: 2.53,
  strain: 963,
  compared: true,
  highMonotony: false,
  highStrain: false,
  ...data,
});

describe('monotonyReading', () => {
  it('tells a week off from an even week, both without a value', () => {
    expect(
      monotonyReading(
        week({
          loads: Array(7).fill(0),
          load: 0,
          monotony: null,
          strain: null,
        }),
      ),
    ).toBe('no-load');
    expect(
      monotonyReading(
        week({
          loads: Array(7).fill(60),
          load: 420,
          monotony: null,
          strain: null,
        }),
      ),
    ).toBe('even');
  });

  it('reads the flags against the athlete’s own weeks', () => {
    expect(
      monotonyReading(week({ highMonotony: true, highStrain: true })),
    ).toBe('high-both');
    expect(monotonyReading(week({ highMonotony: true }))).toBe('high-monotony');
    expect(monotonyReading(week({ highStrain: true }))).toBe('high-strain');
    expect(monotonyReading(week())).toBe('usual');
  });

  it('claims no usual range without enough history', () => {
    expect(monotonyReading(week({ compared: false }))).toBe('new');
  });
});

describe('weekDays', () => {
  it('dates the seven days from Monday, across a DST change', () => {
    // Clocks change on Sunday 29 March 2026 in Europe
    const days = weekDays(week({ start: '2026-03-23' }));
    expect(days.map(({ date }) => date)).toEqual([
      '2026-03-23',
      '2026-03-24',
      '2026-03-25',
      '2026-03-26',
      '2026-03-27',
      '2026-03-28',
      '2026-03-29',
    ]);
    expect(days.at(-1)?.load).toBe(80);
  });
});

describe('evolutionRows', () => {
  it('draws flagged weeks apart, and leaves undefined ones empty', () => {
    const rows = evolutionRows([
      week({ start: '2026-02-23', monotony: null, strain: null }),
      week({ highMonotony: true }),
    ]);
    expect(rows).toEqual([
      {
        start: '2026-02-23',
        monotony: null,
        monotonyHigh: null,
        strain: null,
        strainHigh: null,
      },
      {
        start: '2026-03-02',
        monotony: null,
        monotonyHigh: 2.53,
        strain: 963,
        strainHigh: null,
      },
    ]);
  });
});
