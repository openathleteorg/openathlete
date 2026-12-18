/**
 * Who is fine, who to watch and why: signals a coach can explain, never a
 * single composite score. Each signal comes from one metric against the
 * athlete's own norm (see baseline.ts), from pain they reported, or from
 * their form. With nothing to read, the answer is `unknown`, never "OK".
 */
import { metricUnitMap } from '../metric-unit.map';
import {
  BaselineResult,
  MetricPoint,
  addDays,
  computeBaseline,
  dayNumber,
  levelSince,
  metricProfile,
} from './baseline';
import {
  PAIN_SCORE_MAX,
  TSB_OVERREACHING_THRESHOLD,
  painOutOf10,
} from './form';
import { MetricProfile } from './metric-profile';

export type ReadinessLevel = 'ok' | 'watch' | 'alert' | 'unknown';

export type ReadinessSignalKind =
  | 'hrv'
  | 'hr_rest'
  | 'sleep'
  | 'hooper'
  | 'weight'
  | 'custom'
  | 'pain'
  | 'form'
  | 'questionnaire_missing';

export interface ReadinessSignal {
  kind: ReadinessSignalKind;
  /** `usual`: within the norm, listed so the coach sees what was read */
  level: 'usual' | 'watch' | 'alert';
  /** First day of the episode (YYYY-MM-DD), null when usual */
  since: string | null;
  current: number | null;
  low: number | null;
  high: number | null;
  unit: string;
  metricType?: string;
  customMetricId?: number;
  /** Pain: where; custom metric: its name */
  label?: string;
}

/** A metric whose norm is still building, to say what is missing */
export interface ReadinessBuilding {
  kind: ReadinessSignalKind;
  metricType?: string;
  customMetricId?: number;
  /** The coach's name for a custom measure */
  label?: string;
  have: number;
  need: number;
}

export interface ReadinessMetricInput {
  /** A metric type of the app, or `custom:<id>` */
  key: string;
  series: MetricPoint[];
  /** Required for custom metrics; app metrics use their own */
  profile?: MetricProfile;
  unit?: string;
  label?: string;
}

export interface ReadinessInputs {
  /** The athlete's calendar day, YYYY-MM-DD */
  today: string;
  metrics: ReadinessMetricInput[];
  /** Today's form, when the load is known */
  tsb?: number | null;
  /** Pain not resolved, with the day it was reported */
  pains?: { location: string; painScore: number; reportedOn: string }[];
  /** The coach's questionnaires due and answered over the last 2 weeks */
  questionnaires?: { due: number; answered: number } | null;
}

export interface ReadinessResult {
  level: ReadinessLevel;
  /** Worst first; usual signals last */
  signals: ReadinessSignal[];
  building: ReadinessBuilding[];
  /** The newest day any metric was read, YYYY-MM-DD */
  latestDay: string | null;
}

/** Pain older than this no longer counts as today's state */
const PAIN_RECENT_DAYS = 14;
/** 6/10 and above */
const PAIN_ALERT = 0.6 * PAIN_SCORE_MAX;

const KIND_OF: Partial<Record<string, ReadinessSignalKind>> = {
  HRV_LAST_NIGHT_AVG: 'hrv',
  HR_REST: 'hr_rest',
  SLEEP_DURATION: 'sleep',
  SLEEP_SCORE: 'sleep',
  HOOPER_INDEX: 'hooper',
  WEIGHT: 'weight',
  BODY_FAT: 'weight',
  MUSCLE_MASS: 'weight',
};

const RANK = { alert: 0, watch: 1, usual: 2 } as const;

export const customMetricKey = (id: number) => `custom:${id}`;
export const parseCustomMetricKey = (key: string) => {
  const match = /^custom:(\d+)$/.exec(key);
  return match ? Number(match[1]) : null;
};

export function assessReadiness(inputs: ReadinessInputs): ReadinessResult {
  const { today } = inputs;
  const signals: ReadinessSignal[] = [];
  const building: ReadinessBuilding[] = [];
  let latestDay: string | null = null;
  let readSomething = false;

  for (const metric of inputs.metrics) {
    const customMetricId = parseCustomMetricKey(metric.key) ?? undefined;
    const profile = metric.profile ?? metricProfile(metric.key);
    if (!profile) continue;
    const kind: ReadinessSignalKind =
      customMetricId !== undefined
        ? 'custom'
        : (KIND_OF[metric.key] ?? 'custom');
    const ids = {
      ...(customMetricId === undefined
        ? { metricType: metric.key }
        : { customMetricId }),
    };
    for (const point of metric.series) {
      if (dayNumber(point.day) > dayNumber(today)) continue;
      if (!latestDay || point.day > latestDay)
        latestDay = point.day.slice(0, 10);
    }

    const result: BaselineResult = computeBaseline(
      profile,
      metric.series,
      today,
    );
    const unit =
      metric.unit ??
      (metricUnitMap as Partial<Record<string, string>>)[metric.key] ??
      '';
    if (result.status === 'none') continue;
    if (result.status === 'building') {
      // Only a metric that can alert has a norm worth waiting for
      if (profile.alerts !== false) {
        building.push({
          kind,
          ...ids,
          ...(metric.label !== undefined && { label: metric.label }),
          have: result.have,
          need: result.need,
        });
      }
      if (result.level === 'alert') {
        readSomething = true;
        signals.push({
          kind,
          level: 'alert',
          since: levelSince(profile, metric.series, today),
          current: result.current,
          low: null,
          high: null,
          unit,
          ...ids,
          label: metric.label,
        });
      }
      continue;
    }
    readSomething = true;
    signals.push({
      kind,
      level: result.level,
      since:
        result.level === 'usual'
          ? null
          : levelSince(profile, metric.series, today),
      current: result.current,
      low: result.low,
      high: result.high,
      unit,
      ...ids,
      label: metric.label,
    });
  }

  for (const pain of inputs.pains ?? []) {
    if (pain.painScore <= 0) continue;
    if (dayNumber(today) - dayNumber(pain.reportedOn) > PAIN_RECENT_DAYS)
      continue;
    readSomething = true;
    signals.push({
      kind: 'pain',
      level: pain.painScore >= PAIN_ALERT ? 'alert' : 'watch',
      since: pain.reportedOn.slice(0, 10),
      current: painOutOf10(pain.painScore),
      low: null,
      high: null,
      unit: '/10',
      label: pain.location,
    });
  }

  if (inputs.tsb !== undefined && inputs.tsb !== null) {
    readSomething = true;
    // Form alone never makes an alert: TSB describes the load, not the athlete
    signals.push({
      kind: 'form',
      level: inputs.tsb < TSB_OVERREACHING_THRESHOLD ? 'watch' : 'usual',
      since: null,
      current: inputs.tsb,
      low: TSB_OVERREACHING_THRESHOLD,
      high: null,
      unit: '',
    });
  }

  const questionnaires = inputs.questionnaires;
  if (
    questionnaires &&
    questionnaires.due >= 2 &&
    questionnaires.answered === 0
  ) {
    signals.push({
      kind: 'questionnaire_missing',
      level: 'watch',
      since: null,
      current: questionnaires.answered,
      low: null,
      high: questionnaires.due,
      unit: '',
    });
  }

  signals.sort((a, b) => RANK[a.level] - RANK[b.level]);
  const worst = signals[0]?.level;
  const level: ReadinessLevel = !readSomething
    ? 'unknown'
    : worst === 'alert'
      ? 'alert'
      : worst === 'watch'
        ? 'watch'
        : 'ok';

  return { level, signals, building, latestDay };
}

/** Days of values the readiness needs, today included */
export const READINESS_HISTORY_DAYS = 75;

/** The first day to load for a readiness on `today` */
export const readinessHistoryStart = (today: string) =>
  addDays(today, -(READINESS_HISTORY_DAYS - 1));
