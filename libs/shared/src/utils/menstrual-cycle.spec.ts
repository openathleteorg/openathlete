import { describe, expect, it } from 'vitest';

import { MENSTRUAL_REGULARITY } from '../types/misc/core/menstrual.enum';
import {
  menstrualCalendarDays,
  menstrualPeriodLastDay,
  menstrualPeriodOn,
  summarizeMenstrualCycle,
} from './menstrual-cycle';

/** First days of consecutive cycles of these lengths */
const startsOf = (first: string, lengths: number[]): string[] => {
  const date = new Date(first);
  return [
    first,
    ...lengths.map((length) => {
      date.setUTCDate(date.getUTCDate() + length);
      return date.toISOString().slice(0, 10);
    }),
  ];
};

describe('summarizeMenstrualCycle', () => {
  it('says nothing without a period', () => {
    expect(summarizeMenstrualCycle([], '2026-03-10')).toEqual({
      cycleDay: null,
      currentCycleStart: null,
      cycleLengths: [],
      averageLength: null,
      regularity: MENSTRUAL_REGULARITY.UNKNOWN,
    });
  });

  it('counts the first day of the period as day 1', () => {
    const on = (day: string) =>
      summarizeMenstrualCycle(['2026-03-10'], day).cycleDay;
    expect(on('2026-03-10')).toBe(1);
    expect(on('2026-03-11')).toBe(2);
    expect(on('2026-03-09')).toBeNull();
  });

  it('counts days, not hours, across a clock change and a leap day', () => {
    expect(summarizeMenstrualCycle(['2026-03-20'], '2026-04-03').cycleDay).toBe(
      15,
    );
    expect(summarizeMenstrualCycle(['2028-02-28'], '2028-03-01').cycleDay).toBe(
      3,
    );
  });

  it('measures cycles from one first day to the next, in any order', () => {
    const starts = startsOf('2026-01-01', [28, 30, 26]);
    const summary = summarizeMenstrualCycle(
      [...starts].reverse(),
      '2026-03-30',
    );
    expect(summary).toEqual({
      cycleDay: 5,
      currentCycleStart: '2026-03-26',
      cycleLengths: [28, 30, 26],
      averageLength: 28,
      regularity: MENSTRUAL_REGULARITY.REGULAR,
    });
  });

  it('reads a past day as it was then', () => {
    const starts = startsOf('2026-01-01', [28, 28, 60]);
    expect(summarizeMenstrualCycle(starts, '2026-02-27')).toMatchObject({
      cycleDay: 2,
      cycleLengths: [28, 28],
    });
  });

  it('waits for three complete cycles before judging', () => {
    const regularity = (lengths: number[]) =>
      summarizeMenstrualCycle(startsOf('2026-01-01', lengths), '2027-06-01')
        .regularity;
    expect(regularity([28, 45])).toBe(MENSTRUAL_REGULARITY.UNKNOWN);
    expect(regularity([28, 28, 37])).toBe(MENSTRUAL_REGULARITY.REGULAR);
    expect(regularity([28, 28, 38])).toBe(MENSTRUAL_REGULARITY.IRREGULAR);
  });

  it('forgets the cycles before the last six', () => {
    const summary = summarizeMenstrualCycle(
      startsOf('2026-01-01', [60, 28, 28, 28, 28, 28, 28]),
      '2026-12-01',
    );
    expect(summary.cycleLengths).toEqual([28, 28, 28, 28, 28, 28]);
    expect(summary.regularity).toBe(MENSTRUAL_REGULARITY.REGULAR);
  });
});

describe('menstrualPeriodLastDay', () => {
  it('is the day logged, or the tenth day of a period left open', () => {
    expect(
      menstrualPeriodLastDay({
        startDate: '2026-02-25',
        endDate: '2026-03-01',
      }),
    ).toBe('2026-03-01');
    expect(
      menstrualPeriodLastDay({ startDate: '2026-02-25', endDate: null }),
    ).toBe('2026-03-06');
  });
});

describe('menstrualPeriodOn', () => {
  const open = { startDate: '2026-02-25', endDate: null };
  const closed = { startDate: '2026-01-28', endDate: '2026-02-01' };

  it('finds the period that covers the day', () => {
    expect(menstrualPeriodOn([open, closed], '2026-02-01')).toBe(closed);
    expect(menstrualPeriodOn([open, closed], '2026-02-02')).toBeUndefined();
    expect(menstrualPeriodOn([open, closed], '2026-03-06')).toBe(open);
    expect(menstrualPeriodOn([open, closed], '2026-03-07')).toBeUndefined();
  });
});

describe('menstrualCalendarDays', () => {
  const period = { startDate: '2026-03-03', endDate: '2026-03-04' };

  it('goes from the first period to today, without a prediction', () => {
    expect(
      menstrualCalendarDays([period], {
        from: '2026-03-01',
        to: '2026-03-31',
        today: '2026-03-06',
      }),
    ).toEqual({
      '2026-03-03': { cycleDay: 1, period: true },
      '2026-03-04': { cycleDay: 2, period: true },
      '2026-03-05': { cycleDay: 3, period: false },
      '2026-03-06': { cycleDay: 4, period: false },
    });
  });

  it('starts again at each period, whatever the order', () => {
    const days = menstrualCalendarDays(
      [{ startDate: '2026-03-30', endDate: null }, period],
      { from: '2026-03-29', to: '2026-03-31', today: '2026-04-30' },
    );
    expect(Object.values(days).map(({ cycleDay }) => cycleDay)).toEqual([
      27, 1, 2,
    ]);
  });

  it('stops after 90 days without a period', () => {
    const days = menstrualCalendarDays([period], {
      from: '2026-05-30',
      to: '2026-06-30',
      today: '2026-12-31',
    });
    expect(Object.keys(days).at(-1)).toBe('2026-05-31');
    expect(days['2026-05-31'].cycleDay).toBe(90);
  });
});
