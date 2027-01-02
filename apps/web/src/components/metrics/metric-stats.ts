import { isPaceMetric } from '@/utils/metric-unit';

import {
  BETTER_DIRECTION,
  METRIC_TYPE,
  MetricPoint,
  UnitSystem,
  ZERO_MEANS_MISSING,
  cleanSeries,
  metricToDisplay,
  metricUnitMap,
} from '@openathlete/shared';

import { formatPace, parsePace } from '../training-zone-editor/zone-profiles';

export type { MetricPoint };

export type MetricStatus = 'better' | 'worse' | 'usual' | 'off_range' | null;

export interface MetricAnalysis {
  /** Values kept, oldest first */
  points: MetricPoint[];
  /** Mean of the last 7 values kept, at each value */
  trend: MetricPoint[];
  /** Days hidden from the chart and the figures */
  hiddenDays: Set<string>;
  /** Mean ± 1 SD of the last 60 values, once there are enough of them */
  baseline: { mean: number; low: number; high: number } | null;
  average7: number | null;
  min: number | null;
  max: number | null;
  last: MetricPoint | null;
  /** Average of the last 7 values against the baseline */
  deltaPercent: number | null;
  status: MetricStatus;
}

const BASELINE_WINDOW = 60;
const BASELINE_MIN_VALUES = 14;
const TREND_WINDOW = 7;
/** Half a standard deviation: day to day noise stays "usual" */
const MEANINGFUL_SHIFT = 0.5;

const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

export function analyzeMetric(
  type: METRIC_TYPE,
  series: MetricPoint[],
): MetricAnalysis {
  // The same cleaning as the coach's monitoring (libs/shared)
  const points = cleanSeries(series, ZERO_MEANS_MISSING.has(type));
  const kept = new Set(points.map((point) => point.day));
  const hiddenDays = new Set(
    series.map((point) => point.day).filter((day) => !kept.has(day)),
  );

  const values = points.map((point) => point.value);
  const trend = points.map((point, index) => ({
    day: point.day,
    value: mean(values.slice(Math.max(0, index - TREND_WINDOW + 1), index + 1)),
  }));
  const last = points.at(-1) ?? null;
  const average7 = values.length ? mean(values.slice(-TREND_WINDOW)) : null;

  let baseline: MetricAnalysis['baseline'] = null;
  let deltaPercent: number | null = null;
  let status: MetricStatus = null;
  if (values.length >= BASELINE_MIN_VALUES && average7 !== null) {
    const window = values.slice(-BASELINE_WINDOW);
    const center = mean(window);
    const deviation = Math.sqrt(
      mean(window.map((value) => (value - center) ** 2)),
    );
    baseline = {
      mean: center,
      low: center - deviation,
      high: center + deviation,
    };
    deltaPercent = center ? ((average7 - center) / center) * 100 : null;

    const shift = deviation ? (average7 - center) / deviation : 0;
    const better = BETTER_DIRECTION[type];
    if (Math.abs(shift) < MEANINGFUL_SHIFT) status = 'usual';
    else if (!better) status = 'off_range';
    else status = shift > 0 === (better === 'up') ? 'better' : 'worse';
  }

  return {
    points,
    trend,
    hiddenDays,
    baseline,
    average7,
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
    last,
    deltaPercent,
    status,
  };
}

export function splitMetricHours(value: number) {
  const total = Math.round(value * 60);
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

/** A pace from a speed in the same distance unit: km/h to min/km, mph to min/mi */
export const speedToPace = (speed: number) => formatPace(60 / speed) || '–';

/** Null for anything but m:ss, so that 3.59 is never read as a speed */
export function paceToSpeed(text: string): number | null {
  const pace = parsePace(text);
  return pace ? 60 / pace : null;
}

const PACE_TICK_SECONDS = [1, 2, 5, 10, 15, 30, 60, 120, 300];

/**
 * Axis ticks on round paces, as the speeds the chart plots: a faster pace
 * stays higher. Slowest first.
 */
export function paceTicks(speeds: number[]): number[] {
  const paces = speeds
    .filter((speed) => speed > 0)
    // To a tenth: 3:59 comes back from its speed a few milliseconds off
    .map((speed) => Math.round(36_000 / speed) / 10);
  if (!paces.length) return [0, 1];
  const fastest = Math.min(...paces);
  const slowest = Math.max(...paces);
  const target = (slowest - fastest || slowest * 0.1) / 4;
  const step =
    PACE_TICK_SECONDS.find((seconds) => seconds >= target) ??
    Math.ceil(target / 600) * 600;
  const first = Math.floor(fastest / step);
  const last = Math.max(Math.ceil(slowest / step), first + 1);
  return Array.from(
    { length: last - first + 1 },
    // No speed is a pace of 0:00: the axis then ends at the fastest value
    (_, index) => 3600 / ((last - index) * step || fastest || 1),
  );
}

/** 8.15 hours reads 8 h 09, and a sensor's 39.89 needs no such precision */
export function formatMetricValue(
  type: METRIC_TYPE,
  value: number,
  unitSystem: UnitSystem = 'METRIC',
): string {
  const display = metricToDisplay(type, value, unitSystem);
  if (metricUnitMap[type] === 'h') {
    const { hours, minutes } = splitMetricHours(display);
    return `${hours} h ${String(minutes).padStart(2, '0')}`;
  }
  if (isPaceMetric(type)) return speedToPace(display);
  const digits = Math.abs(display) >= 100 ? 0 : 1;
  return new Intl.NumberFormat(undefined, {
    maximumFractionDigits: digits,
  }).format(display);
}

/** Durations already carry their unit in {@link formatMetricValue} */
export const hasOwnUnit = (type: METRIC_TYPE) => metricUnitMap[type] === 'h';

/** The API stores a metric at a calendar day: never shift it to local time */
export const toMetricDay = (date: string) => date.slice(0, 10);

/** For date-fns: noon stays on the same calendar day in every time zone */
export const metricDayToDate = (day: string) => new Date(`${day}T12:00:00`);

const MS_PER_DAY = 86_400_000;

export const metricDayNumber = (day: string) =>
  Date.parse(`${day}T00:00:00Z`) / MS_PER_DAY;
