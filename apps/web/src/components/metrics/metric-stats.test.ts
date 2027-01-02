import { getMetricUnit } from '@/utils/metric-unit';
import { describe, expect, it } from 'vitest';

import {
  METRIC_TYPE,
  metricFromDisplay,
  metricToDisplay,
} from '@openathlete/shared';

import {
  MetricPoint,
  analyzeMetric,
  formatMetricValue,
  paceTicks,
  paceToSpeed,
  speedToPace,
  toMetricDay,
} from './metric-stats';

const series = (values: number[]): MetricPoint[] =>
  values.map((value, index) => ({
    day: new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
    value,
  }));

const steady = (length: number, around: number) =>
  Array.from({ length }, (_, index) => around + (index % 2 ? 2 : -2));

describe('analyzeMetric', () => {
  it('hides a zero from a metric a watch failed to measure', () => {
    const analysis = analyzeMetric(
      METRIC_TYPE.HRV_LAST_NIGHT_AVG,
      series([...steady(20, 100), 0, 100]),
    );

    expect(analysis.hiddenDays).toEqual(new Set(['2026-01-21']));
    expect(analysis.min).toBe(98);
  });

  it('keeps a zero where it is a real value', () => {
    const analysis = analyzeMetric(
      METRIC_TYPE.DAILY_STEPS,
      series([0, 5000, 0, 8000]),
    );

    expect(analysis.hiddenDays.size).toBe(0);
    expect(analysis.min).toBe(0);
  });

  it('hides a glitch far outside the series', () => {
    const analysis = analyzeMetric(
      METRIC_TYPE.HR_AVG_DAILY,
      series([...steady(20, 42), 193, 42]),
    );

    expect([...analysis.hiddenDays]).toEqual(['2026-01-21']);
    expect(analysis.max).toBe(44);
  });

  it('waits for 14 values before naming a baseline', () => {
    expect(
      analyzeMetric(METRIC_TYPE.WEIGHT, series(steady(13, 60))).baseline,
    ).toBeNull();
    expect(
      analyzeMetric(METRIC_TYPE.WEIGHT, series(steady(14, 60))).baseline,
    ).not.toBeNull();
  });

  it('reads a rising resting heart rate as worse, a rising HRV as better', () => {
    const rising = series([...steady(40, 50), ...steady(7, 60)]);

    expect(analyzeMetric(METRIC_TYPE.HR_REST, rising).status).toBe('worse');
    expect(analyzeMetric(METRIC_TYPE.HRV_LAST_NIGHT_AVG, rising).status).toBe(
      'better',
    );
  });

  it('gives no verdict on a metric with no good direction', () => {
    const rising = series([...steady(40, 50), ...steady(7, 60)]);

    expect(analyzeMetric(METRIC_TYPE.WEIGHT, rising).status).toBe('off_range');
  });

  it('stays usual within day to day noise', () => {
    expect(
      analyzeMetric(METRIC_TYPE.HR_REST, series(steady(30, 50))).status,
    ).toBe('usual');
  });

  it('has nothing to say without values', () => {
    const analysis = analyzeMetric(METRIC_TYPE.VMA, []);

    expect(analysis.last).toBeNull();
    expect(analysis.average7).toBeNull();
    expect(analysis.status).toBeNull();
  });
});

describe('formatMetricValue', () => {
  it('writes durations in hours and minutes', () => {
    expect(formatMetricValue(METRIC_TYPE.SLEEP_DURATION, 8.15)).toBe('8 h 09');
  });

  it('carries minutes over into the next hour', () => {
    expect(formatMetricValue(METRIC_TYPE.SLEEP_DURATION, 4.999)).toBe('5 h 00');
  });

  it('drops the noise of large values', () => {
    expect(formatMetricValue(METRIC_TYPE.DAILY_CALORIES, 242.16)).toBe('242');
  });
});

describe('threshold pace', () => {
  const { PACE_THRESHOLD, VMA } = METRIC_TYPE;

  it('reads as a pace per km or per mile', () => {
    expect(formatMetricValue(PACE_THRESHOLD, 15.06)).toBe('3:59');
    expect(getMetricUnit(PACE_THRESHOLD)).toBe('min/km');
    expect(formatMetricValue(PACE_THRESHOLD, 15.06, 'IMPERIAL')).toBe('6:25');
    expect(getMetricUnit(PACE_THRESHOLD, 'IMPERIAL')).toBe('min/mi');
    expect(formatMetricValue(PACE_THRESHOLD, 0)).toBe('–');
  });

  it('leaves the maximal aerobic speed a speed', () => {
    expect(getMetricUnit(VMA)).toBe('km/h');
    expect(formatMetricValue(VMA, 18)).toBe('18');
  });

  it('stores km/h', () => {
    expect(paceToSpeed('3:59')).toBeCloseTo(15.063, 3);
  });

  it.each(['METRIC', 'IMPERIAL'] as const)(
    'gives back every pace typed, in %s units',
    (unitSystem) => {
      for (let seconds = 120; seconds <= 900; seconds += 1) {
        const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
        const stored = metricFromDisplay(
          PACE_THRESHOLD,
          paceToSpeed(text)!,
          unitSystem,
        );
        expect(
          speedToPace(metricToDisplay(PACE_THRESHOLD, stored, unitSystem)),
        ).toBe(text);
      }
    },
  );

  it('refuses what is not a pace', () => {
    for (const text of ['', '3.59', '3,59', '3:75', '15.06', '0:00']) {
      expect(paceToSpeed(text)).toBeNull();
    }
  });
});

describe('paceTicks', () => {
  const ticks = (...paces: string[]) =>
    paceTicks(paces.map((p) => paceToSpeed(p)!));

  it('puts round paces on the axis, the fastest highest', () => {
    const axis = ticks('4:10', '4:05', '3:59');
    expect(axis.map(speedToPace)).toEqual(['4:10', '4:05', '4:00', '3:55']);
    expect(axis).toEqual([...axis].sort((a, b) => a - b));
  });

  it('keeps every value on the axis', () => {
    for (const paces of [
      ['4:00'],
      ['3:59', '4:00'],
      ['0:30', '59:00'],
      ['0:01'],
    ]) {
      const speeds = paces.map((pace) => paceToSpeed(pace)!);
      const axis = paceTicks(speeds);
      expect(axis.length).toBeGreaterThan(1);
      expect(axis.every(Number.isFinite)).toBe(true);
      expect(axis[0]).toBeLessThanOrEqual(Math.min(...speeds) + 0.01);
      expect(axis.at(-1)).toBeGreaterThanOrEqual(Math.max(...speeds) - 0.01);
    }
  });

  it('survives a stored 0', () => {
    expect(paceTicks([0])).toEqual([0, 1]);
    expect(paceTicks([0, 15]).every(Number.isFinite)).toBe(true);
  });
});

describe('toMetricDay', () => {
  it('keeps the stored calendar day in every time zone', () => {
    expect(toMetricDay('2026-10-21T00:00:00.000Z')).toBe('2026-10-21');
  });
});
