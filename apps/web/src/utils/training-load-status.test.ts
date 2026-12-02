import { describe, expect, it, vi } from 'vitest';

import {
  CTL_MIN_HISTORY_DAYS,
  getAtlStatus,
  getCtlStatus,
} from './training-load-status';

// The labels are not under test: no need for the generated messages
vi.mock('@/paraglide/messages', () => ({ m: {} }));

const DAY = 24 * 60 * 60 * 1000;
const START = new Date('2026-01-01T00:00:00Z').getTime();
const day = (n: number) => new Date(START + n * DAY);

/** One entry per day */
const series = (values: number[]) =>
  values.map((ctl, index) => ({ date: day(index), ctl }));

const ramp = (length: number) =>
  Array.from({ length }, (_, index) => index + 1);

describe('getCtlStatus', () => {
  it('gives no label with less than six weeks of data', () => {
    expect(getCtlStatus(41, series(ramp(CTL_MIN_HISTORY_DAYS - 1)))).toBeNull();
  });

  it('gives a label from six weeks of data', () => {
    expect(getCtlStatus(42, series(ramp(CTL_MIN_HISTORY_DAYS)))).not.toBeNull();
  });

  it('reads a long history: below usual, mid-range, near the high', () => {
    const history = series(ramp(365));
    expect(getCtlStatus(30, history)).toBe('below_usual');
    expect(getCtlStatus(180, history)).toBe('mid_range');
    expect(getCtlStatus(330, history)).toBe('near_high');
  });

  it('reads a flat history as mid-range', () => {
    expect(getCtlStatus(50, series(Array(100).fill(50)))).toBe('mid_range');
  });

  it('ignores the days before the first load', () => {
    // A year of nothing, then 60 steady days: 50 is this athlete's usual
    const history = series([...Array(300).fill(0), ...Array(60).fill(50)]);
    expect(getCtlStatus(50, history)).toBe('mid_range');
  });

  it('gives a new athlete no label until six weeks after the first load', () => {
    const history = series([...Array(300).fill(0), ...ramp(20)]);
    expect(getCtlStatus(20, history)).toBeNull();
  });

  it('gives no label without any load', () => {
    expect(getCtlStatus(0, series(Array(100).fill(0)))).toBeNull();
  });

  it('counts days, not entries', () => {
    const weekly = [0, 7, 14, 21, 28, 35, 42, 49, 56, 63].map((n) => ({
      date: day(n),
      ctl: 20 + n,
    }));
    expect(getCtlStatus(60, weekly)).not.toBeNull();

    const fewDays = series([20, 25, 30, 35, 40]);
    expect(getCtlStatus(40, fewDays)).toBeNull();
  });

  it('does not depend on the order of the entries', () => {
    const history = series(ramp(365));
    expect(getCtlStatus(330, [...history].reverse())).toBe(
      getCtlStatus(330, history),
    );
  });

  it('ignores invalid entries and an invalid current value', () => {
    const history = [
      ...series(Array(60).fill(50)),
      { date: day(61), ctl: NaN },
      { date: day(62), ctl: Infinity },
    ];
    expect(getCtlStatus(50, history)).toBe('mid_range');
    expect(getCtlStatus(NaN, series(Array(60).fill(50)))).toBeNull();
  });
});

describe('getAtlStatus', () => {
  it('reads ATL well above CTL', () => {
    expect(getAtlStatus(120, 80)).toBe('above_ctl');
  });

  it('reads ATL in line with CTL', () => {
    expect(getAtlStatus(90, 100)).toBe('in_line');
  });

  it('reads ATL well below CTL', () => {
    expect(getAtlStatus(60, 100)).toBe('below_ctl');
  });

  it('keeps the form thresholds: -20 and +25 are still in line', () => {
    expect(getAtlStatus(120, 100)).toBe('in_line');
    expect(getAtlStatus(75, 100)).toBe('in_line');
  });

  it('gives no label without a CTL', () => {
    expect(getAtlStatus(50, 0)).toBeNull();
  });

  it('gives no label for invalid values', () => {
    expect(getAtlStatus(NaN, 100)).toBeNull();
    expect(getAtlStatus(50, NaN)).toBeNull();
  });
});
