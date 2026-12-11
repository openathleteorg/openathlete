/**
 * An athlete's norm for a metric, and how far today sits from it.
 *
 * Method:
 * - The current value is the mean of a short window (7 days for HRV and
 *   resting heart rate, 3 nights for sleep), today included. Plews et al.
 *   (2013) showed a 7-day rolling mean of ln rMSSD tracks adaptation far
 *   better than a single morning, so HRV is compared on its logarithm.
 * - The norm is built on the 60 days before that window, once they hold 21
 *   values; before, it is "building". The usual range shown to the coach
 *   is the mean ± 0.5 standard deviation, so a value outside it is at
 *   least worth a look.
 * - A gap of 0.5 standard deviation in the wrong direction is the smallest
 *   change worth a look (`watch`, Buchheit 2014); beyond 1 standard
 *   deviation, and beyond an absolute minimum so that a very steady athlete
 *   is not flagged for a trifle, it is an `alert`.
 * - Metrics with no good direction (weight) compare the change in % against
 *   the mean of the 28 days before, both ways.
 * - The Hooper index (Hooper and Mackinnon 1995: fatigue, stress, soreness
 *   and sleep, 1 to 7 each) is read from the latest answer of 3 days.
 * - A watch writes 0 when it measured nothing, and sync glitches sit far
 *   outside everything else: both are left out before any figure.
 *
 * Days are calendar days (YYYY-MM-DD) compared in UTC, as the API stores
 * metrics, so the result is the same in every time zone.
 */
import { METRIC_TYPE } from '../../types/misc/core/metric-type.enum';
import {
  METRIC_PROFILES,
  MetricDirection,
  MetricProfile,
  MonitoredMetricType,
} from './metric-profile';

export interface MetricPoint {
  /** Calendar day, YYYY-MM-DD */
  day: string;
  value: number;
}

export type BaselineLevel = 'usual' | 'watch' | 'alert';

export type BaselineResult =
  | {
      status: 'building';
      /** Values of the norm so far, and those it needs */
      have: number;
      need: number;
      /** The current value, when the window has enough */
      current: number | null;
      /** Below an absolute floor (sleep), an alert even without a norm */
      level: 'usual' | 'alert';
    }
  | {
      status: 'none';
    }
  | {
      status: 'ready';
      mean: number;
      sd: number;
      /** The usual band, in the metric's units */
      low: number;
      high: number;
      current: number;
      /** Signed gap from the mean, in standard deviations (or % if neutral) */
      deviationSd: number;
      level: BaselineLevel;
      direction: MetricDirection;
    };

const MS_PER_DAY = 86_400_000;
const OUTLIER_MIN_VALUES = 14;
const OUTLIER_DEVIATIONS = 6;
/** Buchheit 2014: the smallest worthwhile change */
const WATCH_SD = 0.5;
const ALERT_SD = 1;

export const dayNumber = (day: string) =>
  Date.parse(`${day.slice(0, 10)}T00:00:00Z`) / MS_PER_DAY;

export const dayFromNumber = (value: number) =>
  new Date(value * MS_PER_DAY).toISOString().slice(0, 10);

export const addDays = (day: string, days: number) =>
  dayFromNumber(dayNumber(day) + days);

export const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** Population standard deviation */
export const standardDeviation = (values: number[]) => {
  const center = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - center) ** 2)));
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** Sync glitches sit far outside anything else, such as a daily mean of 193 bpm */
export function findOutliers(points: MetricPoint[]): Set<string> {
  if (points.length < OUTLIER_MIN_VALUES) return new Set();
  const values = points.map((point) => point.value);
  const center = median(values);
  // 1.4826: scales the median deviation to a standard deviation
  const spread =
    1.4826 * median(values.map((value) => Math.abs(value - center)));
  if (spread === 0) return new Set();
  return new Set(
    points
      .filter(
        (point) => Math.abs(point.value - center) > OUTLIER_DEVIATIONS * spread,
      )
      .map((point) => point.day),
  );
}

/** The values to read: missing zeros and glitches left out, oldest first */
export function cleanSeries(
  series: MetricPoint[],
  zeroMeansMissing: boolean,
): MetricPoint[] {
  const measured = (
    zeroMeansMissing ? series.filter((point) => point.value > 0) : series
  ).filter((point) => Number.isFinite(point.value));
  const outliers = findOutliers(measured);
  return measured
    .filter((point) => !outliers.has(point.day))
    .sort((a, b) => a.day.localeCompare(b.day));
}

/** A profile for a metric of the app, or one a coach defined */
export const profileOf = (type: MonitoredMetricType | MetricProfile) =>
  typeof type === 'string' ? (METRIC_PROFILES[type] as MetricProfile) : type;

/**
 * The norm of a metric and today's level against it.
 * @param series every value known, in any order
 * @param today the athlete's calendar day, YYYY-MM-DD
 */
export function computeBaseline(
  type: MonitoredMetricType | MetricProfile,
  series: MetricPoint[],
  today: string,
): BaselineResult {
  const profile = profileOf(type);
  const todayNumber = dayNumber(today);
  const windowStart = todayNumber - profile.window + 1;
  const baselineStart = windowStart - profile.baselineDays;
  const clean = cleanSeries(
    series.filter((point) => dayNumber(point.day) <= todayNumber),
    profile.zeroMeansMissing,
  );
  const inWindow = clean.filter((point) => dayNumber(point.day) >= windowStart);
  const inBaseline = clean.filter((point) => {
    const day = dayNumber(point.day);
    return day >= baselineStart && day < windowStart;
  });

  const forward = (value: number) =>
    profile.transform === 'ln' ? Math.log(value) : value;
  const back = (value: number) =>
    profile.transform === 'ln' ? Math.exp(value) : value;

  const currentRaw =
    inWindow.length >= profile.minCurrentValues
      ? profile.current === 'latest'
        ? inWindow[inWindow.length - 1].value
        : back(mean(inWindow.map((point) => forward(point.value))))
      : null;
  const belowFloor =
    currentRaw !== null &&
    profile.floor !== undefined &&
    profile.alerts &&
    currentRaw < profile.floor;

  if (inBaseline.length < profile.minBaselineValues) {
    if (!inBaseline.length && currentRaw === null) return { status: 'none' };
    return {
      status: 'building',
      have: inBaseline.length,
      need: profile.minBaselineValues,
      current: currentRaw,
      level: belowFloor ? 'alert' : 'usual',
    };
  }
  if (currentRaw === null) return { status: 'none' };

  const transformed = inBaseline.map((point) => forward(point.value));
  const center = mean(transformed);
  const sd = standardDeviation(transformed);
  const current = forward(currentRaw);

  if (profile.direction === 'neutral') {
    const reference = back(center);
    const percent = reference
      ? ((currentRaw - reference) / reference) * 100
      : 0;
    const watch = profile.percentWatch ?? Infinity;
    const alert = profile.percentAlert ?? Infinity;
    const level: BaselineLevel = !profile.alerts
      ? 'usual'
      : Math.abs(percent) >= alert
        ? 'alert'
        : Math.abs(percent) >= watch
          ? 'watch'
          : 'usual';
    const band = Number.isFinite(watch) ? watch / 100 : 0;
    return {
      status: 'ready',
      mean: reference,
      sd: back(center + sd) - reference,
      low: reference * (1 - band),
      high: reference * (1 + band),
      current: currentRaw,
      deviationSd: percent,
      level,
      direction: 'neutral',
    };
  }

  const deviationSd =
    sd > 0
      ? (current - center) / sd
      : current === center
        ? 0
        : Infinity * Math.sign(current - center);
  // Positive when the gap goes the wrong way
  const badShift = profile.direction === 'up' ? -deviationSd : deviationSd;
  const delta = Math.abs(currentRaw - back(center));
  let level: BaselineLevel = 'usual';
  if (profile.alerts) {
    if (badShift >= ALERT_SD && delta >= profile.minAlertDelta) level = 'alert';
    else if (badShift >= WATCH_SD) level = 'watch';
    if (belowFloor) level = 'alert';
  }

  return {
    status: 'ready',
    mean: back(center),
    sd,
    low: back(center - WATCH_SD * sd),
    high: back(center + WATCH_SD * sd),
    current: currentRaw,
    deviationSd,
    level,
    direction: profile.direction,
  };
}

/** The level of a result, `usual` when there is nothing to compare */
export const baselineLevel = (result: BaselineResult): BaselineLevel =>
  result.status === 'none' ? 'usual' : result.level;

/**
 * The first day of the current episode at this level or worse: the day
 * after the last one that read usual, at most `maxDays` back.
 */
export function levelSince(
  type: MonitoredMetricType | MetricProfile,
  series: MetricPoint[],
  today: string,
  maxDays = 30,
): string | null {
  if (baselineLevel(computeBaseline(type, series, today)) === 'usual')
    return null;
  let since = today;
  for (let back = 1; back <= maxDays; back += 1) {
    const day = addDays(today, -back);
    if (baselineLevel(computeBaseline(type, series, day)) === 'usual') break;
    since = day;
  }
  return since;
}

/** The profile of a metric type, or null when the monitoring skips it */
export const metricProfile = (type: METRIC_TYPE | string) =>
  (METRIC_PROFILES as Partial<Record<string, MetricProfile>>)[type] ?? null;
