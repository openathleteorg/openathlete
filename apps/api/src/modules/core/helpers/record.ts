import {
  Record as PrismaRecord,
  RecordType,
  SportType,
} from '@openathlete/database';
import { ActivityStream, isValidGpsPoint } from '@openathlete/shared';

import {
  highestVerticalSpeed,
  isPlausibleCyclingSpeed,
} from './record-plausibility';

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

// Durations for climbing speed records (VAM): those of power and heart rate,
// so the curves line up, from 5 minutes on. Shorter ones measure the
// altimeter's noise more than the climb
const VERTICAL_SPEED_DURATIONS = TARGET_DURATIONS.filter(
  (duration) => duration >= 300,
);

/**
 * Sports climbed by the athlete's own strength. Lifts carry alpine skiers
 * and snowboarders up, motors help e-bikes, and virtual rides simulate
 * their altitude.
 */
const VERTICAL_SPEED_SPORTS = new Set<string>([
  'RUNNING',
  'TRAIL_RUNNING',
  'WALK',
  'HIKING',
  'SNOWSHOE',
  'CYCLING',
  'MOUNTAIN_BIKE_RIDE',
  'GRAVEL_RIDE',
  'BACKCOUNTRY_SKI',
  'NORDIC_SKI',
]);

/** Altitude is smoothed with the median of this window */
const ALTITUDE_MEDIAN_SECONDS = 30;
/**
 * Metres a second no climber gains: 10,800 m/h, about five times the
 * ~2,200 m/h of the fastest vertical kilometre (see HIGHEST_VERTICAL_SPEED).
 * Altitude rising faster than this for ALTITUDE_JUMP_SECONDS is an altimeter
 * step upwards (a recalibration, GPS altitude taking over) or a lift. No
 * climbing record spans one. Only gains count: a fast descent, on skis or a
 * bike, is real.
 */
const ALTITUDE_JUMP_SPEED = 3;
/**
 * A jump is read between the medians of this many seconds before and after
 * it, not between two samples: altitude from GPS alone wobbles by more than
 * 3 m from one second to the next, and read that way, a watch without a
 * barometer had a "jump" in every window and so no climbing record at all.
 * A step holds; the wobble does not.
 */
const ALTITUDE_JUMP_SECONDS = 5;

// A sample stands for the time until the next one, but no longer than this:
// a longer gap is a pause or a dropout, counted as zero
export const MAX_SAMPLE_HOLD = 15;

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
 * weighted by time so that irregular sampling does not tip the balance. A
 * missing sample counts as zero: a dropout can only lower a record, never
 * make one up.
 */
function computeDurationRecords(
  type: RecordType,
  timeStream: number[],
  valueStream: (number | null)[],
): ComputedRecord[] {
  const length = Math.min(timeStream.length, valueStream.length);
  if (length < 2) return [];
  const value = (i: number) => {
    const sample = valueStream[i];
    return sample !== null && Number.isFinite(sample) ? sample : 0;
  };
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

/**
 * Altitude without its spikes: the median of the samples within 15 s on
 * either side, so a single altimeter spike moves no record. Over time, not
 * distance: on real recordings, averaging over 100 m of distance mixed in
 * samples far away in time wherever the distance stood still (a pause, a
 * lift, GPS lost in a steep gully), and read climbs of up to 2,300 m/h out
 * of 750 m/h walks.
 */
function smoothedAltitude(time: number[], altitude: number[]): number[] {
  const n = Math.min(time.length, altitude.length);
  const half = ALTITUDE_MEDIAN_SECONDS / 2;
  const result: number[] = [];
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < n; i++) {
    while (hi < n && time[hi] <= time[i] + half) hi++;
    while (time[lo] < time[i] - half) lo++;
    const window = altitude
      .slice(lo, hi)
      .filter(Number.isFinite)
      .sort((x, y) => x - y);
    result.push(
      window.length ? window[Math.floor(window.length / 2)] : altitude[i],
    );
  }
  return result;
}

/**
 * Whether the altitude steps up at this sample: the median of the seconds
 * from it on lies higher above the median of the seconds before it than
 * ALTITUDE_JUMP_SPEED allows over the time between the two. Across a pause
 * or a dropout, that time takes in the gap.
 */
function isAltitudeJump(
  time: number[],
  altitude: number[],
  i: number,
  length: number,
): boolean {
  if (i === 0) return false;
  const median = (from: number, to: number) => {
    const window = altitude
      .slice(from, to)
      .filter(Number.isFinite)
      .sort((x, y) => x - y);
    return window.length ? window[Math.floor(window.length / 2)] : null;
  };
  let from = i - 1;
  while (from > 0 && time[from - 1] > time[i - 1] - ALTITUDE_JUMP_SECONDS)
    from--;
  let to = i + 1;
  while (to < length && time[to] < time[i] + ALTITUDE_JUMP_SECONDS) to++;
  const before = median(from, i);
  const after = median(i, to);
  if (before === null || after === null) return false;
  // The medians sit half a window from the sample on either side, and a
  // gap in the recording lies between them
  const seconds =
    ALTITUDE_JUMP_SECONDS + Math.max(time[i] - time[i - 1] - 1, 0);
  return after - before > ALTITUDE_JUMP_SPEED * seconds;
}

/**
 * Fastest climbing over each duration, in metres per hour: the smoothed
 * altitude gained between the start and the end of the stretch, read
 * between samples at the end. A net gain, so the remaining noise cancels
 * out, and elapsed time, so a pause can only make it slower. A stretch
 * across an upward altitude jump (see ALTITUDE_JUMP_SECONDS) does not count, nor one whose ends the
 * smoothing reads the jump into; the climbs on either side of it still do.
 * A stretch faster than a human climbs spoils its samples: no window over
 * them counts, as it would read part of the lift, and the activity keeps
 * its best climb elsewhere at that duration. Samples without an altitude are
 * passed over, so a dropout reads like a gap in the recording.
 */
function computeVerticalSpeedRecords(
  recordedTime: number[],
  recordedAltitude: (number | null)[],
): ComputedRecord[] {
  const timeStream: number[] = [];
  const rawAltitude: number[] = [];
  recordedAltitude.slice(0, recordedTime.length).forEach((value, i) => {
    if (value === null) return;
    timeStream.push(recordedTime[i]);
    rawAltitude.push(value);
  });
  const altitude = smoothedAltitude(timeStream, rawAltitude);
  // The median reads 15 s on either side: a jump that close to either end
  // of a window still moves its smoothed altitude there
  const reach = ALTITUDE_MEDIAN_SECONDS / 2;
  // Upward jumps of the raw altitude, counted up to each sample
  const samples: { t: number; alt: number; jumps: number }[] = [];
  const length = Math.min(timeStream.length, altitude.length);
  let jumps = 0;
  for (let i = 0; i < length; i++) {
    if (!Number.isFinite(timeStream[i]) || !Number.isFinite(altitude[i]))
      continue;
    if (isAltitudeJump(timeStream, rawAltitude, i, length)) jumps++;
    samples.push({ t: timeStream[i], alt: altitude[i], jumps });
  }
  if (samples.length < 2) return [];
  const records: ComputedRecord[] = [];
  for (const duration of VERTICAL_SPEED_DURATIONS) {
    const limit = highestVerticalSpeed(duration);
    // Every window of this duration, from its first sample to the sample
    // after its end
    const windows: {
      first: number;
      last: number;
      value: number;
      jump: boolean;
    }[] = [];
    let last = 0;
    // The samples the smoothing reads before the window and after it
    let before = 0;
    let after = 0;
    for (let first = 0; first < samples.length; first++) {
      const end = samples[first].t + duration;
      if (end > samples[samples.length - 1].t) break;
      while (last + 1 < samples.length && samples[last + 1].t <= end) last++;
      const a = samples[last];
      const next = Math.min(last + 1, samples.length - 1);
      const b = samples[next];
      const altitudeAtEnd =
        b.t > a.t
          ? a.alt + ((b.alt - a.alt) * (end - a.t)) / (b.t - a.t)
          : a.alt;
      const value = ((altitudeAtEnd - samples[first].alt) / duration) * 3600;
      while (samples[before].t < samples[first].t - reach) before++;
      if (after < next) after = next;
      while (
        after + 1 < samples.length &&
        samples[after + 1].t <= samples[next].t + reach
      )
        after++;
      windows.push({
        first,
        last: next,
        value,
        jump: samples[after].jumps > samples[before].jumps,
      });
    }
    // Samples of a window faster than a human climbs are spoilt: a window
    // overlapping them would read the end of the lift. A jump is a single
    // step, so only the windows across it are left out
    const spoilt = new Array<number>(samples.length + 1).fill(0);
    for (const window of windows) {
      if (!window.jump && window.value > limit) {
        spoilt[window.first] += 1;
        spoilt[window.last + 1] -= 1;
      }
    }
    const spoiltBefore = [0];
    for (let i = 0, cover = 0; i < samples.length; i++) {
      cover += spoilt[i];
      spoiltBefore.push(spoiltBefore[i] + (cover > 0 ? 1 : 0));
    }
    let best: { value: number; start: number } | null = null;
    for (const window of windows) {
      if (window.jump) continue;
      if (spoiltBefore[window.last + 1] > spoiltBefore[window.first]) continue;
      if (!best || window.value > best.value)
        best = { value: window.value, start: samples[window.first].t };
    }
    if (!best || best.value <= 0) continue;
    records.push({
      type: 'VERTICAL_SPEED',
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

/** Most climbing over each distance, none across a gap in the altitude. */
function computeElevationGainRecords(
  timeStream: number[],
  cumulativeDistances: number[],
  altitude: (number | null)[],
  pauseJumps?: number[],
): ComputedRecord[] {
  const length = Math.min(altitude.length, cumulativeDistances.length);
  const cumulative = [0];
  const discontinuities = [0];
  for (let i = 1; i < length; i++) {
    const from = altitude[i - 1];
    const to = altitude[i];
    const diff = from === null || to === null ? NaN : to - from;
    const seconds = timeStream[i] - timeStream[i - 1];
    const continuous =
      Number.isFinite(diff) &&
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
 * Only long paused intervals in cycling sports with an existing speed limit are screened;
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
      !isPlausibleCyclingSpeed(distance, elapsed, sport);
    jumps.push(jumps[i - 1] + (jump ? 1 : 0));
  }
  return jumps.at(-1) ? jumps : undefined;
}

/**
 * Records of an activity: pace and climbing by recorded distance, with GPS
 * as a fallback; power and heart rate by duration and, in sports climbed by
 * the athlete's own strength, climbing speed by duration.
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
    // Climbing needs the altitude only: a treadmill with an incline has none
    ...(altitude?.length && sport && VERTICAL_SPEED_SPORTS.has(sport)
      ? computeVerticalSpeedRecords(time, altitude)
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
