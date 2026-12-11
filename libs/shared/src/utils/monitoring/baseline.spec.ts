import { describe, expect, it } from 'vitest';

import { METRIC_TYPE } from '../../types/misc/core/metric-type.enum';
import { MetricPoint, addDays, computeBaseline, levelSince } from './baseline';
import { METRIC_PROFILES, MetricProfile } from './metric-profile';

const TODAY = '2026-12-10';

/** One value a day, `days` days back from `end` (included), oldest first */
function daily(
  end: string,
  days: number,
  value: (index: number) => number,
): MetricPoint[] {
  return Array.from({ length: days }, (_, index) => ({
    day: addDays(end, index - days + 1),
    value: value(index),
  }));
}

/**
 * A smooth norm whose mean and sd are exact over every 4 days (0, +, 0, -),
 * as real values spread, rather than two clusters
 */
const WAVE = [0, Math.SQRT2, 0, -Math.SQRT2];
const steady = (end: string, days: number, center: number, sd: number) =>
  daily(end, days, (index) => center + sd * WAVE[index % 4]);

/** 60 days of norm, then a 7-day window at `current` */
const withWindow = (
  center: number,
  sd: number,
  current: number,
  window = 7,
): MetricPoint[] => [
  ...steady(addDays(TODAY, -window), 60, center, sd),
  ...daily(TODAY, window, () => current),
];

describe('computeBaseline', () => {
  it('says the norm is building until it holds 21 values', () => {
    const series = [
      ...steady(addDays(TODAY, -7), 12, 60, 5),
      ...daily(TODAY, 7, () => 60),
    ];
    expect(computeBaseline(METRIC_TYPE.HR_REST, series, TODAY)).toMatchObject({
      status: 'building',
      have: 12,
      need: 21,
      level: 'usual',
    });
  });

  it('has nothing to say without values', () => {
    expect(computeBaseline(METRIC_TYPE.HR_REST, [], TODAY)).toEqual({
      status: 'none',
    });
  });

  it('needs 4 values of 7 for the current value', () => {
    const series = [
      ...steady(addDays(TODAY, -7), 60, 50, 2),
      ...daily(TODAY, 3, () => 70),
    ];
    expect(computeBaseline(METRIC_TYPE.HR_REST, series, TODAY)).toEqual({
      status: 'none',
    });
  });

  it('reads the norm from the 60 days before the window, not the window', () => {
    const result = computeBaseline(
      METRIC_TYPE.HR_REST,
      withWindow(50, 2, 50),
      TODAY,
    );
    expect(result).toMatchObject({
      status: 'ready',
      current: 50,
      level: 'usual',
    });
    if (result.status !== 'ready') return;
    expect(result.sd).toBeCloseTo(2);
    expect([result.low, result.mean, result.high]).toEqual([
      expect.closeTo(49),
      expect.closeTo(50),
      expect.closeTo(51),
    ]);
  });

  // Resting HR, lower is better: sd 2 bpm, min delta 3 bpm
  it.each([
    [50.99, 'usual'],
    [51.01, 'watch'],
    // 1.5 sd but under the 3 bpm the alert needs
    [52.9, 'watch'],
    [53.01, 'alert'],
    // Better than usual is never a worry
    [40, 'usual'],
  ] as const)('resting HR at %s reads %s', (current, level) => {
    expect(
      computeBaseline(METRIC_TYPE.HR_REST, withWindow(50, 2, current), TODAY),
    ).toMatchObject({ level });
  });

  it('compares HRV on its logarithm, lower being worse', () => {
    const series = [
      ...daily(
        addDays(TODAY, -7),
        60,
        (index) => 60 * Math.exp(0.1 * WAVE[index % 4]),
      ),
      ...daily(TODAY, 7, () => 60 * Math.exp(-0.11)),
    ];
    const result = computeBaseline(
      METRIC_TYPE.HRV_LAST_NIGHT_AVG,
      series,
      TODAY,
    );
    expect(result).toMatchObject({ status: 'ready', level: 'alert' });
    if (result.status !== 'ready') return;
    expect(result.mean).toBeCloseTo(60);
    expect(result.low).toBeCloseTo(60 * Math.exp(-0.05));
    expect(result.deviationSd).toBeCloseTo(-1.1);
    // Higher HRV is fine
    expect(
      computeBaseline(
        METRIC_TYPE.HRV_LAST_NIGHT_AVG,
        [...series.slice(0, 60), ...daily(TODAY, 7, () => 60 * Math.exp(0.3))],
        TODAY,
      ),
    ).toMatchObject({ level: 'usual' });
  });

  it('leaves out zeros a watch wrote when it measured nothing', () => {
    const series = withWindow(50, 2, 50).map((point, index) =>
      index % 5 === 0 ? { ...point, value: 0 } : point,
    );
    expect(computeBaseline(METRIC_TYPE.HR_REST, series, TODAY)).toMatchObject({
      status: 'ready',
      current: 50,
      level: 'usual',
    });
  });

  it('leaves out a glitch far outside the series', () => {
    const series = steady(TODAY, 67, 50, 2);
    series[series.length - 1] = { ...series[series.length - 1], value: 193 };
    const result = computeBaseline(METRIC_TYPE.HR_REST, series, TODAY);
    expect(result).toMatchObject({ level: 'usual' });
    expect(result.status === 'ready' && result.current).toBeLessThan(52);
  });

  it('copes with gaps: a value every other day is enough', () => {
    const series = withWindow(50, 2, 54).filter((_, index) => index % 2 === 0);
    expect(computeBaseline(METRIC_TYPE.HR_REST, series, TODAY)).toMatchObject({
      status: 'ready',
      level: 'alert',
    });
  });

  it('ignores values after today', () => {
    const series = [
      ...withWindow(50, 2, 50),
      ...daily(addDays(TODAY, 3), 3, () => 80),
    ];
    expect(computeBaseline(METRIC_TYPE.HR_REST, series, TODAY)).toMatchObject({
      level: 'usual',
    });
  });

  describe('sleep', () => {
    it('averages 3 nights', () => {
      const result = computeBaseline(
        METRIC_TYPE.SLEEP_DURATION,
        withWindow(7.5, 0.3, 7.5, 3),
        TODAY,
      );
      expect(result).toMatchObject({ status: 'ready', level: 'usual' });
    });

    it('alerts under 6 h on average, whatever the norm', () => {
      expect(
        computeBaseline(
          METRIC_TYPE.SLEEP_DURATION,
          withWindow(5.8, 0.2, 5.9, 3),
          TODAY,
        ),
      ).toMatchObject({ level: 'alert' });
    });

    it('alerts under the floor even while the norm builds', () => {
      expect(
        computeBaseline(
          METRIC_TYPE.SLEEP_DURATION,
          daily(TODAY, 5, () => 5.5),
          TODAY,
        ),
      ).toMatchObject({ status: 'building', level: 'alert', current: 5.5 });
    });

    it('needs 20 minutes below the norm to alert', () => {
      // 1.5 sd below, but only 15 minutes
      expect(
        computeBaseline(
          METRIC_TYPE.SLEEP_DURATION,
          withWindow(7.5, 1 / 6, 7.25, 3),
          TODAY,
        ),
      ).toMatchObject({ level: 'watch' });
    });
  });

  describe('Hooper index', () => {
    const answers = (latest: number, ageDays: number) => [
      ...steady(addDays(TODAY, -3), 60, 12, 2).filter(
        (_, index) => index % 3 === 0,
      ),
      { day: addDays(TODAY, -ageDays), value: latest },
    ];

    it('reads the latest answer of 3 days', () => {
      expect(
        computeBaseline(METRIC_TYPE.HOOPER_INDEX, answers(17, 1), TODAY),
      ).toMatchObject({ status: 'ready', current: 17, level: 'alert' });
    });

    it('has no current value from an older answer', () => {
      expect(
        computeBaseline(METRIC_TYPE.HOOPER_INDEX, answers(17, 3), TODAY),
      ).toEqual({ status: 'none' });
    });

    it('reads a lower index as better', () => {
      expect(
        computeBaseline(METRIC_TYPE.HOOPER_INDEX, answers(7, 0), TODAY),
      ).toMatchObject({ level: 'usual' });
    });
  });

  describe('weight', () => {
    const weights = (current: number) => [
      ...daily(addDays(TODAY, -7), 28, () => 70).filter(
        (_, index) => index % 4 === 0,
      ),
      { day: TODAY, value: current },
    ];

    it.each([
      [70.69, 'usual'],
      [70.71, 'watch'],
      [71.41, 'alert'],
      [68.59, 'alert'],
      [69.29, 'watch'],
    ] as const)('%s kg against 70 reads %s, both ways', (current, level) => {
      expect(
        computeBaseline(METRIC_TYPE.WEIGHT, weights(current), TODAY),
      ).toMatchObject({ status: 'ready', level, direction: 'neutral' });
    });

    it('gives the change in %', () => {
      const result = computeBaseline(METRIC_TYPE.WEIGHT, weights(71.4), TODAY);
      expect(result.status === 'ready' && result.deviationSd).toBeCloseTo(2);
    });
  });

  it('never raises a level for body fat', () => {
    expect(
      computeBaseline(
        METRIC_TYPE.BODY_FAT,
        [...steady(addDays(TODAY, -7), 8, 12, 0.2), { day: TODAY, value: 20 }],
        TODAY,
      ),
    ).toMatchObject({ status: 'ready', level: 'usual' });
  });

  it('works with a profile a coach defined', () => {
    const jump: MetricProfile = {
      ...METRIC_PROFILES[METRIC_TYPE.HR_REST],
      direction: 'up',
      minAlertDelta: 0,
      zeroMeansMissing: false,
    };
    expect(computeBaseline(jump, withWindow(40, 1, 38), TODAY)).toMatchObject({
      level: 'alert',
    });
  });
});

describe('levelSince', () => {
  it('dates an episode from its first day, and ends it', () => {
    const series = [
      ...steady(addDays(TODAY, -5), 60, 50, 2),
      ...daily(TODAY, 5, () => 56),
    ];
    // The window needs 4 high days of 7 before its mean goes past 1 sd
    const since = levelSince(METRIC_TYPE.HR_REST, series, TODAY);
    expect(since).toBe(addDays(TODAY, -3));
    expect(
      levelSince(METRIC_TYPE.HR_REST, withWindow(50, 2, 50), TODAY),
    ).toBeNull();
  });
});
