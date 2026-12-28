import { METRIC_TYPE } from '../../types/misc/core/metric-type.enum';

/** Which way is better: `up` higher, `down` lower, `neutral` neither */
export type MetricDirection = 'up' | 'down' | 'neutral';

/**
 * How the monitoring reads one metric: its direction, the window of its
 * current value, and when a gap from the athlete's norm is worth a look.
 * Values are in the units of `metricUnitMap`.
 */
export interface MetricProfile {
  direction: MetricDirection;
  /** `ln`: compared on its logarithm, as rMSSD is skewed (Plews 2013) */
  transform: 'none' | 'ln';
  /** Days averaged into the current value, today included */
  window: number;
  /** Values the window needs before it says anything */
  minCurrentValues: number;
  /** `latest`: the newest value of the window rather than their mean */
  current: 'mean' | 'latest';
  /** Days of norm before the window, and the values it needs */
  baselineDays: number;
  minBaselineValues: number;
  /** Smallest absolute gap from the norm that can raise an alert */
  minAlertDelta: number;
  /** Neutral metrics: change against the norm, in %, for watch and alert */
  percentWatch?: number;
  percentAlert?: number;
  /** An alert below this current value, whatever the norm */
  floor?: number;
  /** False: shown as a trend, never raises a level */
  alerts: boolean;
  /** A watch writes 0 when it did not measure the value */
  zeroMeansMissing: boolean;
  /** What a person can plausibly enter; outside, they confirm */
  plausibleMin: number;
  plausibleMax: number;
  decimals: number;
}

const DAILY: Omit<
  MetricProfile,
  'direction' | 'plausibleMin' | 'plausibleMax' | 'decimals' | 'minAlertDelta'
> = {
  transform: 'none',
  window: 7,
  minCurrentValues: 4,
  current: 'mean',
  baselineDays: 60,
  minBaselineValues: 21,
  alerts: true,
  zeroMeansMissing: true,
};

/** Three nights, of which two are enough */
const THREE_NIGHTS = { window: 3, minCurrentValues: 2 } as const;

/** A body measurement taken once a week as often as every day */
const BODY: Omit<
  MetricProfile,
  'plausibleMin' | 'plausibleMax' | 'decimals' | 'alerts'
> = {
  ...DAILY,
  direction: 'neutral',
  minCurrentValues: 1,
  baselineDays: 28,
  minBaselineValues: 2,
  minAlertDelta: 0,
};

/** The metrics the monitoring follows, in the order it lists them */
export const METRIC_PROFILES = {
  [METRIC_TYPE.HRV_LAST_NIGHT_AVG]: {
    ...DAILY,
    direction: 'up',
    transform: 'ln',
    minAlertDelta: 3,
    plausibleMin: 10,
    plausibleMax: 200,
    decimals: 0,
  },
  [METRIC_TYPE.HR_REST]: {
    ...DAILY,
    direction: 'down',
    minAlertDelta: 3,
    plausibleMin: 30,
    plausibleMax: 100,
    decimals: 0,
  },
  [METRIC_TYPE.SLEEP_DURATION]: {
    ...DAILY,
    ...THREE_NIGHTS,
    direction: 'up',
    // 20 minutes
    minAlertDelta: 1 / 3,
    floor: 6,
    plausibleMin: 2,
    plausibleMax: 14,
    decimals: 2,
  },
  [METRIC_TYPE.SLEEP_SCORE]: {
    ...DAILY,
    ...THREE_NIGHTS,
    direction: 'up',
    minAlertDelta: 5,
    plausibleMin: 0,
    plausibleMax: 100,
    decimals: 0,
  },
  [METRIC_TYPE.HOOPER_INDEX]: {
    ...DAILY,
    // Answered once or twice a week: the latest answer of the last 3 days
    window: 3,
    minCurrentValues: 1,
    current: 'latest',
    minBaselineValues: 8,
    direction: 'down',
    minAlertDelta: 2,
    zeroMeansMissing: false,
    plausibleMin: 4,
    plausibleMax: 28,
    decimals: 0,
  },
  [METRIC_TYPE.WEIGHT]: {
    ...BODY,
    percentWatch: 1,
    percentAlert: 2,
    alerts: true,
    plausibleMin: 35,
    plausibleMax: 150,
    decimals: 1,
  },
  [METRIC_TYPE.BODY_FAT]: {
    ...BODY,
    alerts: false,
    zeroMeansMissing: false,
    plausibleMin: 3,
    plausibleMax: 45,
    decimals: 1,
  },
  [METRIC_TYPE.MUSCLE_MASS]: {
    ...BODY,
    alerts: false,
    zeroMeansMissing: false,
    plausibleMin: 15,
    plausibleMax: 90,
    decimals: 1,
  },
} satisfies Partial<Record<METRIC_TYPE, MetricProfile>>;

export type MonitoredMetricType = keyof typeof METRIC_PROFILES;

export const MONITORED_METRIC_TYPES = Object.keys(
  METRIC_PROFILES,
) as MonitoredMetricType[];

export const isMonitoredMetric = (type: string): type is MonitoredMetricType =>
  type in METRIC_PROFILES;

/** Automatic alerts a coach gets until they change them */
export const DEFAULT_AUTO_ALERT_METRICS: MonitoredMetricType[] = [
  METRIC_TYPE.HRV_LAST_NIGHT_AVG,
  METRIC_TYPE.HR_REST,
  METRIC_TYPE.SLEEP_DURATION,
  METRIC_TYPE.HOOPER_INDEX,
];

/**
 * Which way is better for any metric. A metric left out has no good
 * direction of its own.
 */
export const BETTER_DIRECTION: Partial<Record<METRIC_TYPE, 'up' | 'down'>> = {
  [METRIC_TYPE.HRV_LAST_NIGHT_AVG]: 'up',
  [METRIC_TYPE.RMSSD]: 'up',
  [METRIC_TYPE.SLEEP_DURATION]: 'up',
  [METRIC_TYPE.SLEEP_SCORE]: 'up',
  [METRIC_TYPE.SLEEP_DEEP_DURATION]: 'up',
  [METRIC_TYPE.BODY_BATTERY_CHARGED]: 'up',
  [METRIC_TYPE.VMA]: 'up',
  // Stored as a speed: faster is better
  [METRIC_TYPE.PACE_THRESHOLD]: 'up',
  [METRIC_TYPE.VO2MAX]: 'up',
  [METRIC_TYPE.VO2MAX_CYCLING]: 'up',
  [METRIC_TYPE.FTP_CYCLING]: 'up',
  [METRIC_TYPE.FTP_RUNNING]: 'up',
  [METRIC_TYPE.CRITICAL_POWER_CYCLING]: 'up',
  [METRIC_TYPE.CRITICAL_POWER_RUNNING]: 'up',
  [METRIC_TYPE.HR_REST]: 'down',
  [METRIC_TYPE.HR_MIN_DAILY]: 'down',
  [METRIC_TYPE.STRESS_AVERAGE]: 'down',
  [METRIC_TYPE.FITNESS_AGE]: 'down',
  // Hooper and Mackinnon (1995): the sum of fatigue, stress, soreness and
  // sleep quality, each worse when higher
  [METRIC_TYPE.HOOPER_INDEX]: 'down',
};

/** A watch reports 0 for these when it did not measure them */
export const ZERO_MEANS_MISSING = new Set<METRIC_TYPE>([
  METRIC_TYPE.HR_MAX,
  METRIC_TYPE.HR_THRESHOLD,
  METRIC_TYPE.HR_REST,
  METRIC_TYPE.HR_MIN_DAILY,
  METRIC_TYPE.HR_AVG_DAILY,
  METRIC_TYPE.HR_MAX_DAILY,
  METRIC_TYPE.RMSSD,
  METRIC_TYPE.HRV_LAST_NIGHT_AVG,
  METRIC_TYPE.HRV_LAST_NIGHT_5MIN_HIGH,
  METRIC_TYPE.PULSE_OX_AVG,
  METRIC_TYPE.PULSE_OX_MIN,
  METRIC_TYPE.SLEEP_DURATION,
  METRIC_TYPE.SLEEP_SCORE,
  METRIC_TYPE.SLEEP_SPO2_AVG,
  METRIC_TYPE.WEIGHT,
  // Power profile: 0 W / 0 kJ is never a real value. Without this guard an
  // athlete with no recent sub-60 s effort would persist a 0 Pmax placeholder
  // (the API contract already says "value must be positive"). Review 2.6.
  METRIC_TYPE.CRITICAL_POWER_CYCLING,
  METRIC_TYPE.W_PRIME_CYCLING,
  METRIC_TYPE.PMAX_CYCLING,
]);

/** Metrics stored as a gap from a reference, so below zero */
const SIGNED_METRICS = new Set<METRIC_TYPE>([METRIC_TYPE.SKIN_TEMP_DEVIATION]);

/**
 * What the API accepts for a metric: physically possible values. Narrower
 * plausible bounds only warn (`METRIC_PROFILES`).
 */
export function metricValueLimits(type: METRIC_TYPE): {
  min: number;
  max: number;
} {
  switch (type) {
    case METRIC_TYPE.SKIN_TEMP_DEVIATION:
      return { min: -10, max: 10 };
    case METRIC_TYPE.HOOPER_INDEX:
      return { min: 4, max: 28 };
    case METRIC_TYPE.SLEEP_SCORE:
    case METRIC_TYPE.BODY_FAT:
    case METRIC_TYPE.BODY_WATER:
    case METRIC_TYPE.PULSE_OX_AVG:
    case METRIC_TYPE.PULSE_OX_MIN:
    case METRIC_TYPE.SLEEP_SPO2_AVG:
      return { min: 0, max: 100 };
    case METRIC_TYPE.SLEEP_DURATION:
    case METRIC_TYPE.SLEEP_REM_DURATION:
    case METRIC_TYPE.SLEEP_DEEP_DURATION:
    case METRIC_TYPE.SLEEP_LIGHT_DURATION:
    case METRIC_TYPE.SLEEP_AWAKE_DURATION:
    case METRIC_TYPE.NAP_DURATION:
      return { min: 0, max: 24 };
    case METRIC_TYPE.HR_REST:
    case METRIC_TYPE.HR_MAX:
    case METRIC_TYPE.HR_THRESHOLD:
      return { min: 0, max: 260 };
    case METRIC_TYPE.WEIGHT:
      return { min: 0, max: 400 };
    default:
      return {
        min: SIGNED_METRICS.has(type) ? -Number.MAX_VALUE : 0,
        max: Number.MAX_VALUE,
      };
  }
}
