import { describe, expect, it } from 'vitest';

import { METRIC_TYPE } from '../../types/misc/core/metric-type.enum';
import { MetricPoint, addDays } from './baseline';
import { METRIC_PROFILES } from './metric-profile';
import {
  assessReadiness,
  customMetricKey,
  parseCustomMetricKey,
} from './readiness';

const TODAY = '2026-12-10';
const WAVE = [0, Math.SQRT2, 0, -Math.SQRT2];

/** 60 days of norm around `center`, then 7 days at `current` */
const series = (center: number, sd: number, current: number): MetricPoint[] => [
  ...Array.from({ length: 60 }, (_, index) => ({
    day: addDays(TODAY, index - 66),
    value: center + sd * WAVE[index % 4],
  })),
  ...Array.from({ length: 7 }, (_, index) => ({
    day: addDays(TODAY, index - 6),
    value: current,
  })),
];

describe('assessReadiness', () => {
  it('is unknown without any data, never OK by default', () => {
    expect(assessReadiness({ today: TODAY, metrics: [] })).toMatchObject({
      level: 'unknown',
      signals: [],
    });
  });

  it('is unknown while every norm builds, and says what is missing', () => {
    const result = assessReadiness({
      today: TODAY,
      metrics: [
        { key: METRIC_TYPE.HR_REST, series: series(50, 2, 50).slice(-20) },
      ],
    });
    expect(result.level).toBe('unknown');
    expect(result.building).toEqual([
      { kind: 'hr_rest', metricType: 'HR_REST', have: 13, need: 21 },
    ]);
  });

  it('is OK when everything read is usual, and lists it', () => {
    const result = assessReadiness({
      today: TODAY,
      metrics: [{ key: METRIC_TYPE.HR_REST, series: series(50, 2, 50) }],
    });
    expect(result.level).toBe('ok');
    expect(result.signals).toEqual([
      expect.objectContaining({ kind: 'hr_rest', level: 'usual', since: null }),
    ]);
    expect(result.latestDay).toBe(TODAY);
  });

  it('takes the worst signal, worst first', () => {
    const result = assessReadiness({
      today: TODAY,
      metrics: [
        { key: METRIC_TYPE.HR_REST, series: series(50, 2, 51.5) },
        { key: METRIC_TYPE.HRV_LAST_NIGHT_AVG, series: series(60, 3, 50) },
      ],
    });
    expect(result.level).toBe('alert');
    expect(result.signals.map((signal) => [signal.kind, signal.level])).toEqual(
      [
        ['hrv', 'alert'],
        ['hr_rest', 'watch'],
      ],
    );
    expect(result.signals[0]).toMatchObject({
      unit: 'ms',
      since: expect.any(String),
    });
  });

  it('reads recent pain by its score', () => {
    const pain = (painScore: number, reportedOn: string) =>
      assessReadiness({
        today: TODAY,
        metrics: [],
        pains: [{ location: 'knee', painScore, reportedOn }],
      });
    expect(pain(0.6, TODAY)).toMatchObject({
      level: 'alert',
      signals: [{ kind: 'pain', current: 6, unit: '/10', label: 'knee' }],
    });
    expect(pain(0.3, addDays(TODAY, -3)).level).toBe('watch');
    // Older than two weeks: no longer today's state
    expect(pain(0.9, addDays(TODAY, -15)).level).toBe('unknown');
  });

  it('only ever watches the form', () => {
    expect(
      assessReadiness({ today: TODAY, metrics: [], tsb: -40 }),
    ).toMatchObject({
      level: 'watch',
      signals: [{ kind: 'form', level: 'watch' }],
    });
    expect(assessReadiness({ today: TODAY, metrics: [], tsb: -19 }).level).toBe(
      'ok',
    );
  });

  it('watches questionnaires left unanswered, without making a state of them', () => {
    expect(
      assessReadiness({
        today: TODAY,
        metrics: [],
        questionnaires: { due: 2, answered: 0 },
      }).level,
    ).toBe('unknown');
    expect(
      assessReadiness({
        today: TODAY,
        metrics: [{ key: METRIC_TYPE.HR_REST, series: series(50, 2, 50) }],
        questionnaires: { due: 3, answered: 0 },
      }).level,
    ).toBe('watch');
  });

  it('reads a custom metric with its own profile', () => {
    const result = assessReadiness({
      today: TODAY,
      metrics: [
        {
          key: customMetricKey(12),
          series: series(40, 1, 37),
          profile: {
            ...METRIC_PROFILES[METRIC_TYPE.HR_REST],
            direction: 'up',
            minAlertDelta: 0,
          },
          unit: 'cm',
          label: 'CMJ',
        },
      ],
    });
    expect(result.signals[0]).toMatchObject({
      kind: 'custom',
      customMetricId: 12,
      level: 'alert',
      unit: 'cm',
      label: 'CMJ',
    });
    expect(parseCustomMetricKey('custom:12')).toBe(12);
    expect(parseCustomMetricKey('WEIGHT')).toBeNull();
  });
});
