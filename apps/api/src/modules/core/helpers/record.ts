import {
  Record as PrismaRecord,
  RecordType,
  SportType,
} from '@openathlete/database';
import { ActivityStream, isValidGpsPoint } from '@openathlete/shared';

import { isPlausibleRecord } from './record-plausibility';

// Target distances for all record types (in meters)
const TARGET_DISTANCES = [
  400, // 400m
  800, // 800m
  1000, // 1000m
  1500, // 1500m
  3000, // 3000m
  5000, // 5000m
  10000, // 10k
  15000, // 15k
  20000, // 20k
  21097.5, // Semi
  42195, // Marathon
  50000, // 50km
  100000, // 100km
];

// Durations for power and heart rate records (in seconds)
const TARGET_DURATIONS = [5, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200];

// A sample stands for the time until the next one, but no longer than this:
// a longer gap is a pause or a dropout, counted as zero
const MAX_SAMPLE_HOLD = 15;

// A broad discontinuity guard, not a sport-specific performance threshold.
const MAX_DISTANCE_SPEED = 100; // metres per second

/**
 * Calculate cumulative distances from latlng stream
 * This is expensive, so we compute it once and reuse.
 * No distance is counted across a GPS gap: the distance stays flat, which
 * can only make a segment slower, never invent a faster one.
 */
function calculateCumulativeDistances(
  latlngStream: number[][],
  time: number[],
): number[] {
  const cumulativeDistances: number[] = [0];
  for (let i = 1; i < latlngStream.length; i++) {
    const previous = latlngStream[i - 1];
    const current = latlngStream[i];
    const distance =
      isValidGpsPoint(previous) && isValidGpsPoint(current)
        ? calculateHaversineDistance(
            previous[0],
            previous[1],
            current[0],
            current[1],
          )
        : 0;
    const seconds = time[i] - time[i - 1];
    const continuous = seconds > 0 && distance <= seconds * MAX_DISTANCE_SPEED;
    cumulativeDistances.push(
      cumulativeDistances[i - 1] + (continuous ? distance : 0),
    );
  }
  return cumulativeDistances;
}

type ComputedRecord = Pick<
  PrismaRecord,
  'distance' | 'duration' | 'value' | 'startDuration' | 'endDuration' | 'type'
>;

/**
 * A stretch of exactly targetDistance starting at a recorded point. It ends
 * between `right - 1` and `right`, `fraction` of the way: positions are
 * interpolated there, so the result no longer depends on a point happening
 * to fall at the target distance, which sparse recordings rarely provide.
 */
type Stretch = { left: number; right: number; fraction: number };

function* stretchesOf(
  cumulativeDistances: number[],
  targetDistance: number,
): Generator<Stretch> {
  let right = 0;
  for (let left = 0; left < cumulativeDistances.length; left++) {
    while (
      right < cumulativeDistances.length &&
      cumulativeDistances[right] - cumulativeDistances[left] < targetDistance
    ) {
      right++;
    }
    if (right === cumulativeDistances.length) return;
    // right > left, since a stretch of zero length never reaches the target
    const before = cumulativeDistances[right - 1] - cumulativeDistances[left];
    const step = cumulativeDistances[right] - cumulativeDistances[right - 1];
    yield { left, right, fraction: (targetDistance - before) / step };
  }
}

/** A cumulative series read at the end of a stretch. */
function at(series: number[], { right, fraction }: Stretch): number {
  return series[right - 1] + (series[right] - series[right - 1]) * fraction;
}

/**
 * Best stretch for each target distance, `score` returning the value to
 * keep (higher is better), or null when the stretch has no data.
 */
function bestStretches(
  type: RecordType,
  timeStream: number[],
  cumulativeDistances: number[],
  score: (stretch: Stretch) => { value: number; rank: number } | null,
  pauseJumps?: number[],
): ComputedRecord[] {
  const records: ComputedRecord[] = [];
  for (const targetDistance of TARGET_DISTANCES) {
    let best: { value: number; rank: number; stretch: Stretch } | null = null;
    for (const stretch of stretchesOf(cumulativeDistances, targetDistance)) {
      if (pauseJumps && pauseJumps[stretch.right] > pauseJumps[stretch.left]) {
        continue;
      }
      const result = score(stretch);
      if (result && (!best || result.rank > best.rank)) {
        best = { ...result, stretch };
      }
    }
    if (!best) continue;
    records.push({
      type,
      distance: targetDistance,
      duration: null,
      value: best.value,
      startDuration: Math.round(timeStream[best.stretch.left]),
      endDuration: Math.round(at(timeStream, best.stretch)),
    });
  }
  return records;
}

/**
 * Fastest time over each distance. Pauses stay in: elapsed time only makes
 * a stretch slower, so the fastest one avoids them on its own.
 */
function computeSpeedRecords(
  timeStream: number[],
  cumulativeDistances: number[],
  pauseJumps?: number[],
): ComputedRecord[] {
  return bestStretches(
    'SPEED',
    timeStream,
    cumulativeDistances,
    (stretch) => {
      const time = at(timeStream, stretch) - timeStream[stretch.left];
      return time > 0 ? { value: time, rank: -time } : null;
    },
    pauseJumps,
  );
}

/**
 * Best average of a sampled value (power, heart rate) over each duration,
 * weighted by time so that irregular sampling does not tip the balance.
 */
function computeDurationRecords(
  type: RecordType,
  timeStream: number[],
  valueStream: number[],
): ComputedRecord[] {
  const length = Math.min(timeStream.length, valueStream.length);
  if (length < 2) return [];
  const value = (i: number) =>
    Number.isFinite(valueStream[i]) ? valueStream[i] : 0;
  const hold = (i: number) =>
    i + 1 < length
      ? Math.min(timeStream[i + 1] - timeStream[i], MAX_SAMPLE_HOLD)
      : 0;
  // integral[i]: value accumulated from the first sample to sample i
  const integral = [0];
  for (let i = 1; i < length; i++) {
    integral.push(integral[i - 1] + value(i - 1) * hold(i - 1));
  }
  const integralAt = (i: number, t: number) =>
    integral[i] + value(i) * Math.min(t - timeStream[i], hold(i));

  const records: ComputedRecord[] = [];
  for (const duration of TARGET_DURATIONS) {
    let best: { value: number; start: number } | null = null;
    let last = 0;
    for (let first = 0; first < length; first++) {
      const end = timeStream[first] + duration;
      if (end > timeStream[length - 1]) break;
      while (last + 1 < length && timeStream[last + 1] <= end) last++;
      const average = (integralAt(last, end) - integral[first]) / duration;
      if (!best || average > best.value) {
        best = { value: average, start: timeStream[first] };
      }
    }
    if (!best || best.value <= 0) continue;
    records.push({
      type,
      distance: null,
      duration,
      value: best.value,
      startDuration: Math.round(best.start),
      endDuration: Math.round(best.start + duration),
    });
  }
  return records;
}

// Generous allowances for altitude noise and rapid changes in steep terrain.
const ALTITUDE_NOISE_ALLOWANCE = 10; // metres
const MAX_VERTICAL_RATE = 20; // metres per second

/** Most climbing over each distance. */
function computeElevationGainRecords(
  timeStream: number[],
  cumulativeDistances: number[],
  altitude: number[],
  pauseJumps?: number[],
): ComputedRecord[] {
  const length = Math.min(altitude.length, cumulativeDistances.length);
  const cumulative = [0];
  const discontinuities = [0];
  for (let i = 1; i < length; i++) {
    const diff = altitude[i] - altitude[i - 1];
    const seconds = timeStream[i] - timeStream[i - 1];
    const continuous =
      Number.isFinite(altitude[i - 1]) &&
      Number.isFinite(altitude[i]) &&
      seconds > 0 &&
      Math.abs(diff) <= ALTITUDE_NOISE_ALLOWANCE + seconds * MAX_VERTICAL_RATE;
    cumulative.push(cumulative[i - 1] + (continuous ? Math.max(diff, 0) : 0));
    discontinuities.push(discontinuities[i - 1] + (continuous ? 0 : 1));
  }
  return bestStretches(
    'ELEVATION_GAIN',
    timeStream,
    cumulativeDistances.slice(0, length),
    (stretch) => {
      if (discontinuities[stretch.right] > discontinuities[stretch.left]) {
        return null;
      }
      const gain = at(cumulative, stretch) - cumulative[stretch.left];
      return { value: gain, rank: gain };
    },
    pauseJumps,
  );
}

/**
 * Count implausible jumps in the same cumulative distance used for records.
 * Only a long paused interval is screened against the existing speed limits;
 * ordinary movement during a stop and samples with a missing resume can
 * still describe real efforts.
 */
function countPauseJumps(
  time: number[],
  cumulativeDistances: number[],
  timerPaused: ActivityStream['timerPaused'],
  sport: SportType,
): number[] | undefined {
  if (timerPaused?.length !== time.length || !timerPaused.includes(1)) {
    return undefined;
  }
  const jumps = [0];
  for (let i = 1; i < time.length; i++) {
    const elapsed = time[i] - time[i - 1];
    const distance = cumulativeDistances[i] - cumulativeDistances[i - 1];
    const jump =
      timerPaused[i - 1] === 1 &&
      elapsed > MAX_SAMPLE_HOLD &&
      !isPlausibleRecord({ type: 'SPEED', distance, value: elapsed }, sport);
    jumps.push(jumps[i - 1] + (jump ? 1 : 0));
  }
  return jumps.at(-1) ? jumps : undefined;
}

/**
 * Records of an activity: pace and climbing by recorded distance, with GPS
 * as a fallback; power and heart rate by duration.
 */
export const computeRecords = (
  stream: ActivityStream,
  sport: SportType,
): ComputedRecord[] => {
  const { time, distance, latlng, altitude, heartrate, watts } = stream;
  if (!time || time.length === 0) return [];

  const records = [
    ...(watts?.length ? computeDurationRecords('POWER', time, watts) : []),
    ...(heartrate?.length
      ? computeDurationRecords('HEARTRATE', time, heartrate)
      : []),
  ];

  const firstPoint = latlng?.find(isValidGpsPoint);
  const hasRoute =
    latlng?.length === time.length &&
    firstPoint &&
    latlng.some(
      (point) =>
        isValidGpsPoint(point) &&
        (point[0] !== firstPoint[0] || point[1] !== firstPoint[1]),
    );
  if (!hasRoute && sport !== 'VIRTUAL_RIDE') return records;

  // Recorded distance can stay continuous when a virtual route relocates.
  const recordedDistance =
    distance?.length === time.length &&
    distance.every(
      (value, index) =>
        Number.isFinite(value) &&
        value >= 0 &&
        (index === 0 ||
          (value >= distance[index - 1] &&
            value - distance[index - 1] <=
              (time[index] - time[index - 1]) * MAX_DISTANCE_SPEED)),
    );
  const cumulativeDistances = recordedDistance
    ? distance!
    : hasRoute
      ? calculateCumulativeDistances(latlng!, time)
      : null;
  if (!cumulativeDistances) return records;
  const pauseJumps = countPauseJumps(
    time,
    cumulativeDistances,
    stream.timerPaused,
    sport,
  );
  return [
    ...computeSpeedRecords(time, cumulativeDistances, pauseJumps),
    ...(altitude?.length
      ? computeElevationGainRecords(
          time,
          cumulativeDistances,
          altitude,
          pauseJumps,
        )
      : []),
    ...records,
  ];
};

function calculateHaversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371000;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}
