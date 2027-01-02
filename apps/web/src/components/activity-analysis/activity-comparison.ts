import { m } from '@/paraglide/messages';
import { formatNumber } from '@/utils/number-format';
import { Units } from '@/utils/units';

import {
  ActivityEvent,
  ActivityStream,
  EVENT_TYPE,
  Event,
  MIN_DECOUPLING_SECONDS,
  MS_TO_MPH,
  SPORT_TYPE,
  SpeedUnit,
  formatDuration,
  formatSpeedUnit,
  getSportConfig,
  isPaceUnit,
  paceDistanceMeters,
} from '@openathlete/shared';

import {
  ACTIVITY_STAT_KEYS,
  ActivityStatKey,
  ActivityStatsInput,
  getActivityStatKeys,
  getElapsedSeconds,
} from '../event-details/activity-stat-keys';
import {
  DecouplingOutput,
  decouplingOutput,
  displayedEfficiencyFactor,
  rowsDecoupling,
} from './stream-decoupling';
import { buildChartRows } from './tracks';

/**
 * A row of the comparison: the activity page's tiles, but equipment, which
 * has no difference to show, and with the training load the page shows
 * beside them.
 */
export type ComparisonStatKey =
  Exclude<ActivityStatKey, 'equipment'> | 'trainingLoad';

/** The rows read from the streams, once they are loaded */
export type StreamStatKey = 'efficiencyFactor' | 'decoupling';

/**
 * A and B, everywhere the comparison shows them: the table's columns, and
 * the colours their series will take on charts.
 */
export const COMPARED_SIDES = {
  a: { letter: 'A', color: 'var(--chart-2)' },
  b: { letter: 'B', color: 'var(--chart-1)' },
} as const;

export type ComparableActivity = ActivityStatsInput &
  Pick<
    ActivityEvent,
    'distance' | 'averageSpeed' | 'elevationGain' | 'trainingLoad'
  >;

/**
 * The rows of two activities of the same sport: every tile either one shows,
 * so a value only one of them recorded still reads against a blank.
 */
export function comparisonStatKeys(
  a: ComparableActivity,
  b: ComparableActivity,
): ComparisonStatKey[] {
  const shown = new Set([...getActivityStatKeys(a), ...getActivityStatKeys(b)]);
  const keys: ComparisonStatKey[] = ACTIVITY_STAT_KEYS.filter(
    (key): key is Exclude<ActivityStatKey, 'equipment'> =>
      key !== 'equipment' && shown.has(key),
  );
  if (isPositive(a.trainingLoad) || isPositive(b.trainingLoad))
    keys.push('trainingLoad');
  return keys;
}

const isPositive = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/** The stored value of a row, in metres, seconds or m/s; null when absent */
export function comparisonStatValue(
  activity: ComparableActivity,
  key: ComparisonStatKey,
): number | null {
  switch (key) {
    case 'distance':
      return activity.distance;
    case 'averageSpeed':
      return positiveOrNull(activity.averageSpeed);
    case 'maxSpeed':
      return positiveOrNull(activity.maxSpeed);
    case 'gap':
      return positiveOrNull(activity.averageGapSpeed);
    case 'movingTime':
      return activity.movingTime;
    case 'elapsedTime':
      return getElapsedSeconds(activity);
    case 'elevationGain':
      return activity.elevationGain;
    case 'averageHeartrate':
      return positiveOrNull(activity.averageHeartrate);
    case 'maxHeartrate':
      return positiveOrNull(activity.maxHeartrate);
    case 'averagePower':
      return positiveOrNull(activity.averageWatts);
    case 'normalizedPower':
      return positiveOrNull(activity.weightedAverageWatts);
    case 'maxPower':
      return positiveOrNull(activity.maxWatts);
    case 'averageCadence':
      return positiveOrNull(activity.averageCadence);
    case 'caloriesConsumed':
      return positiveOrNull(activity.caloriesConsumed);
    case 'sweatLost':
      return positiveOrNull(activity.sweatLostMl);
    case 'fluidsIngested':
      return positiveOrNull(activity.fluidsIngestedMl);
    case 'trainingLoad':
      return positiveOrNull(activity.trainingLoad);
  }
}

const positiveOrNull = (value: number | null | undefined) =>
  isPositive(value) ? value : null;

/**
 * How a row reads: the value as the activity page writes it, and the number
 * behind that text, so a difference is the gap between the values on screen.
 */
interface Display {
  value: (stored: number) => number;
  text: (shown: number) => string;
  /** The difference's magnitude, written like the values */
  differenceText: (shown: number) => string;
  unit: string;
}

const fixed = (digits: number): Pick<Display, 'text' | 'differenceText'> => ({
  text: (shown) => formatNumber(shown, digits),
  differenceText: (shown) => formatNumber(shown, digits),
});
const round = (value: number, digits: number) =>
  Math.round(value * 10 ** digits) / 10 ** digits;
const whole: Pick<Display, 'value' | 'text' | 'differenceText'> = {
  value: Math.round,
  ...fixed(0),
};
const duration: Display = {
  value: Math.round,
  text: formatDuration,
  differenceText: formatDuration,
  unit: '',
};

function speedDisplay(unit: SpeedUnit): Display {
  if (isPaceUnit(unit)) {
    // Whole seconds per 100 m, 500 m, km or mile, as formatSpeed rounds them
    const meters = paceDistanceMeters(unit);
    return {
      value: (speed) => Math.round(meters / speed),
      text: formatDuration,
      differenceText: formatDuration,
      unit: formatSpeedUnit(unit),
    };
  }
  const factor = unit === 'km/h' ? 3.6 : unit === 'mph' ? MS_TO_MPH : 1;
  return {
    value: (speed) => round(speed * factor, 2),
    ...fixed(2),
    unit: formatSpeedUnit(unit),
  };
}

function display(
  key: ComparisonStatKey,
  units: Units,
  speedUnit: SpeedUnit,
): Display {
  switch (key) {
    case 'distance':
      return {
        value: (meters) => round(units.distanceValue(meters), 2),
        ...fixed(2),
        unit: units.distanceLabel,
      };
    case 'averageSpeed':
    case 'maxSpeed':
    case 'gap':
      return speedDisplay(speedUnit);
    case 'movingTime':
    case 'elapsedTime':
      return duration;
    case 'elevationGain':
      return {
        value: units.elevation,
        ...fixed(0),
        unit: units.elevationLabel,
      };
    case 'averageHeartrate':
    case 'maxHeartrate':
      return { ...whole, unit: m.bpm() };
    case 'averagePower':
    case 'normalizedPower':
    case 'maxPower':
      return { ...whole, unit: m.watts() };
    case 'averageCadence':
      return { ...whole, unit: m.rpm() };
    case 'caloriesConsumed':
      return { ...whole, unit: m.kcal() };
    case 'sweatLost':
    case 'fluidsIngested':
      return { ...whole, unit: m.ml() };
    case 'trainingLoad':
      return { ...whole, unit: m.trimp_unit() };
  }
}

// A typographic minus, as wide as the plus
const MINUS = '−';

export interface ComparisonRow {
  key: ComparisonStatKey | StreamStatKey;
  /** What the values are in, empty for durations */
  unit: string;
  a: string | null;
  b: string | null;
  /** A minus B, signed, as the values read; null when either is missing */
  difference: string | null;
  /** The difference's sign: a negative pace is a faster one */
  sign: -1 | 0 | 1 | null;
}

/**
 * The summary of two activities side by side, in the user's units, with the
 * difference of each value: A minus B, so that A reads against B. Paces
 * differ in time per distance, the way they are read: −0:12 /km is faster.
 */
export function comparisonRows(
  a: ComparableActivity,
  b: ComparableActivity,
  units: Units,
): ComparisonRow[] {
  const speedUnit = units.speedUnit(getSportConfig(a.sport).speedUnit);
  return comparisonStatKeys(a, b).map((key) =>
    compareValues(
      key,
      comparisonStatValue(a, key),
      comparisonStatValue(b, key),
      display(key, units, speedUnit),
    ),
  );
}

/** A row of two stored values, written as `display` shows them */
function compareValues(
  key: ComparisonRow['key'],
  storedA: number | null,
  storedB: number | null,
  { value, text, differenceText, unit }: Display,
): ComparisonRow {
  // Incomplete streams can yield non-finite efficiency or drift estimates.
  const shownValue = (stored: number | null) =>
    stored !== null && Number.isFinite(stored) ? value(stored) : null;
  const shownA = shownValue(storedA);
  const shownB = shownValue(storedB);
  const format = (shown: number | null) =>
    shown === null ? null : text(shown);

  if (shownA === null || shownB === null) {
    return {
      key,
      unit,
      a: format(shownA),
      b: format(shownB),
      difference: null,
      sign: null,
    };
  }
  // Rounded again: 10.07 - 10.02 is 0.04999... in floating point
  const delta = round(shownA - shownB, 6);
  const sign = delta > 0 ? 1 : delta < 0 ? -1 : 0;
  const magnitude = differenceText(Math.abs(delta));
  return {
    key,
    unit,
    a: format(shownA),
    b: format(shownB),
    difference:
      sign === 0 ? magnitude : `${sign > 0 ? '+' : MINUS}${magnitude}`,
    sign,
  };
}

function streamDecoupling(
  rows: ReturnType<typeof buildChartRows>['rows'],
  output: DecouplingOutput,
) {
  return rows.length > 1
    ? rowsDecoupling(rows, output, [0, rows.length - 1])
    : null;
}

/**
 * The efficiency factor and aerobic decoupling of both activities, over
 * the whole of each, as their decoupling cards read them before leaving a
 * warm-up out. Both read heart rate against the same output, power or
 * pace, or the rows are left out: watts per beat do not compare with
 * metres per beat. A decoupling under 20 minutes says nothing and is left
 * blank.
 */
export function streamComparisonRows(
  a: ActivityStream | undefined,
  b: ActivityStream | undefined,
  sport: SPORT_TYPE,
): ComparisonRow[] {
  const rowsA = buildChartRows(a, sport, 'time', { smooth: false });
  const rowsB = buildChartRows(b, sport, 'time', { smooth: false });
  const output = decouplingOutput(rowsA.tracks, rowsB.tracks);
  if (!output) return [];
  const resultA = streamDecoupling(rowsA.rows, output);
  const resultB = streamDecoupling(rowsB.rows, output);

  const efficiency = (result: typeof resultA) =>
    result ? displayedEfficiencyFactor(result, output) : null;
  const decoupling = (result: typeof resultA) =>
    result && result.durationSec >= MIN_DECOUPLING_SECONDS
      ? result.percent
      : null;
  const rows = [
    compareValues(
      'efficiencyFactor',
      efficiency(resultA),
      efficiency(resultB),
      {
        value: (ef) => round(ef, 2),
        ...fixed(2),
        unit:
          output === 'power'
            ? m.activity_ef_unit_power()
            : m.activity_ef_unit_speed(),
      },
    ),
    compareValues('decoupling', decoupling(resultA), decoupling(resultB), {
      value: (percent) => round(percent, 1),
      ...fixed(1),
      unit: `${m.percent_symbol()} · ${
        output === 'power'
          ? m.activity_decoupling_kind_power()
          : m.activity_decoupling_kind_pace()
      }`,
    }),
  ];
  return rows.filter((row) => row.a !== null || row.b !== null);
}

export type ComparisonProblem = 'notFound' | 'notComparable';

/**
 * Why two events cannot be compared, if they cannot: both must be activities,
 * two different ones, of the same athlete and sport. The server already
 * refuses an activity the user may not read; this catches a hand-edited link.
 */
export function comparisonProblem(
  a: Event | undefined,
  b: Event | undefined,
): ComparisonProblem | null {
  if (a?.type !== EVENT_TYPE.ACTIVITY || b?.type !== EVENT_TYPE.ACTIVITY)
    return 'notFound';
  if (
    a.eventId === b.eventId ||
    !a.athleteId ||
    a.athleteId !== b.athleteId ||
    a.sport !== b.sport
  )
    return 'notComparable';
  return null;
}
