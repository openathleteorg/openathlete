import { monotonyWeeks, weekMonotony } from './training-monotony';

/** Loads by date from a Monday, one per day */
const fromMonday = (monday: string, loads: number[]) =>
  new Map(
    loads.map((load, day) => {
      const date = new Date(`${monday}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + day);
      return [date.toISOString().slice(0, 10), load] as const;
    }),
  );

describe('weekMonotony', () => {
  it('counts rest days as 0 and divides by the population deviation', () => {
    // Three sessions of 100, four rest days: mean 300/7, SD 100√12/7
    const week = weekMonotony(
      fromMonday('2026-03-02', [100, 0, 100, 0, 100]),
      '2026-03-02',
    );
    expect(week.loads).toEqual([100, 0, 100, 0, 100, 0, 0]);
    expect(week.load).toBe(300);
    const monotony = 3 / Math.sqrt(12);
    expect(week.monotony).toBeCloseTo(monotony, 2);
    expect(week.strain).toBe(Math.round(300 * monotony));
  });

  it('matches a worked example', () => {
    // 60 on six days, 80 on the seventh: mean 62.86, SD 6.999
    const week = weekMonotony(
      fromMonday('2026-03-02', [60, 60, 60, 60, 60, 60, 80]),
      '2026-03-02',
    );
    expect(week.monotony).toBe(8.98);
    expect(week.strain).toBe(3952);
  });

  it.each([
    ['no training', 0],
    ['the same load every day', 60],
    ['a load float sums would not keep even', 0.1],
  ])('leaves both undefined with %s', (_, load) => {
    const week = weekMonotony(
      fromMonday('2026-03-02', Array(7).fill(load)),
      '2026-03-02',
    );
    expect(week.monotony).toBeNull();
    expect(week.strain).toBeNull();
    expect(week.load).toBeCloseTo(load * 7, 5);
  });

  it('keeps seven days across a DST change', () => {
    // US clocks spring forward on Sunday 8 March 2026, Europe's on the 29th;
    // the unit tests run with TZ=America/New_York among others
    for (const monday of ['2026-03-02', '2026-03-23', '2026-10-19']) {
      const loads = [10, 20, 30, 40, 50, 60, 70];
      const week = weekMonotony(fromMonday(monday, loads), monday);
      expect(week.loads).toEqual(loads);
    }
  });
});

describe('monotonyWeeks', () => {
  /** `count` weeks from 5 January 2026 (a Monday), each with `loads` */
  const history = (count: number, loads: (week: number) => number[]) => {
    const map = new Map<string, number>();
    for (let week = 0; week < count; week++) {
      const monday = new Date(Date.UTC(2026, 0, 5 + week * 7))
        .toISOString()
        .slice(0, 10);
      for (const [date, load] of fromMonday(monday, loads(week))) {
        map.set(date, load);
      }
    }
    return map;
  };
  const varied = [60, 0, 60, 30, 0, 90, 0];

  it('lists the completed weeks that end in the period, Monday first', () => {
    const weeks = monotonyWeeks(
      history(6, () => varied),
      {
        from: '2026-01-14',
        // A Saturday: that week is not over
        through: '2026-02-07',
        firstDay: '2026-01-05',
      },
    );
    expect(weeks.map(({ start }) => start)).toEqual([
      '2026-01-12',
      '2026-01-19',
      '2026-01-26',
    ]);
  });

  it('skips the weeks before the first load', () => {
    // A first load on Wednesday 7 January: that week holds days with no data
    const loads = history(3, () => varied);
    loads.delete('2026-01-05');
    const weeks = monotonyWeeks(loads, {
      from: '2025-12-01',
      through: '2026-01-25',
      firstDay: '2026-01-07',
    });
    expect(weeks.map(({ start }) => start)).toEqual([
      '2026-01-12',
      '2026-01-19',
    ]);
    expect(
      monotonyWeeks(loads, {
        from: '2025-12-01',
        through: '2026-01-25',
        firstDay: null,
      }),
    ).toEqual([]);
  });

  it('flags a week above all of the 12 before it', () => {
    // Ten varied weeks, then one with the same 60 six days out of seven
    const loads = history(11, (week) =>
      week === 10 ? [60, 60, 60, 60, 60, 60, 0] : varied,
    );
    const weeks = monotonyWeeks(loads, {
      from: '2026-01-05',
      through: '2026-03-22',
      firstDay: '2026-01-05',
    });
    const last = weeks.at(-1)!;
    expect(last.start).toBe('2026-03-16');
    expect(last.highMonotony).toBe(true);
    expect(last.highStrain).toBe(true);
    // The same varied week, every week: never above its past
    expect(weeks.slice(0, -1).some((week) => week.highMonotony)).toBe(false);
  });

  it('needs four weeks of history before comparing', () => {
    const loads = history(4, (week) =>
      week === 3 ? [60, 60, 60, 60, 60, 60, 0] : varied,
    );
    const weeks = monotonyWeeks(loads, {
      from: '2026-01-05',
      through: '2026-02-01',
      firstDay: '2026-01-05',
    });
    expect(weeks).toHaveLength(4);
    expect(weeks.map(({ compared }) => compared)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(weeks.some((week) => week.highMonotony || week.highStrain)).toBe(
      false,
    );
  });

  it('ignores weeks without a value in the history', () => {
    // Four varied weeks, a week off, then a high week: 4 defined weeks
    const loads = history(6, (week) =>
      week === 4
        ? Array(7).fill(0)
        : week === 5
          ? [60, 60, 60, 60, 60, 60, 0]
          : varied,
    );
    const [, , , , off, high] = monotonyWeeks(loads, {
      from: '2026-01-05',
      through: '2026-02-15',
      firstDay: '2026-01-05',
    });
    expect(off.monotony).toBeNull();
    expect(off.highMonotony).toBe(false);
    expect(high.compared).toBe(true);
    expect(high.highMonotony).toBe(true);
  });

  it('compares with the 12 weeks before only', () => {
    // A very even week long ago no longer counts once 12 weeks have passed
    const even = [60, 60, 60, 60, 60, 60, 0];
    const higher = [60, 60, 60, 60, 60, 30, 0];
    const loads = history(14, (week) =>
      week === 0 ? even : week === 13 ? higher : varied,
    );
    const weeks = monotonyWeeks(loads, {
      from: '2026-01-05',
      through: '2026-04-12',
      firstDay: '2026-01-05',
    });
    const last = weeks.at(-1)!;
    expect(last.start).toBe('2026-04-06');
    expect(last.monotony!).toBeLessThan(weeks[0].monotony!);
    expect(last.highMonotony).toBe(true);
  });
});
