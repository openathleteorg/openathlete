import { ActivityProfileKind } from '@openathlete/database';
import {
  ActivityStream,
  SPORT_TYPE,
  smoothAltitude,
  supportsCyclingAnalysis,
} from '@openathlete/shared';

export interface ProfileBin {
  kind: ActivityProfileKind;
  bin: number;
  seconds: number;
  value: number;
}

const RUNNING = new Set<string>([SPORT_TYPE.RUNNING, SPORT_TYPE.TRAIL_RUNNING]);

/** Sports where slope decides the pace, on top of running and cycling */
const CLIMBING = new Set<string>([
  SPORT_TYPE.HIKING,
  SPORT_TYPE.BACKCOUNTRY_SKI,
  SPORT_TYPE.NORDIC_SKI,
  SPORT_TYPE.ROLLER_SKI,
  SPORT_TYPE.SNOWSHOE,
]);

/** Slope is read over this distance: shorter, it is altitude noise */
const GRADE_SEGMENT_M = 50;
const MAX_GRADE_PERCENT = 25;
const MIN_MOVING_SPEED = 0.3;
/** Heart rate lags behind the first minutes of an effort */
const HEART_RATE_WARMUP_S = 5 * 60;
const SPEED_BANDS_PER_KMH = 2;
const POWER_BAND_W = 10;
/** Shorter outings say nothing of how an effort holds */
const DRIFT_MIN_SECONDS = 60 * 60;

/** Metres gained between two samples, null when either has no altitude */
function climbBetween(
  altitude: (number | null)[],
  from: number,
  to: number,
): number | null {
  const a = altitude[from];
  const b = altitude[to];
  return a === null || b === null ? null : b - a;
}

/** Vertical speed by slope, over stretches of about 50 m in motion */
function gradeBins(stream: ActivityStream): ProfileBin[] {
  const { time, distance, altitude } = stream;
  if (!time?.length || !distance?.length || !altitude?.length) return [];
  const n = Math.min(time.length, distance.length, altitude.length);
  const smooth = smoothAltitude(altitude.slice(0, n), distance.slice(0, n));

  const bins = new Map<number, { seconds: number; vertical: number }>();
  let start = 0;
  for (let i = 1; i < n; i++) {
    const metres = distance[i] - distance[start];
    if (metres < GRADE_SEGMENT_M) continue;
    const seconds = time[i] - time[start];
    const climbed = climbBetween(smooth, start, i);
    if (
      climbed !== null &&
      seconds > 0 &&
      metres / seconds >= MIN_MOVING_SPEED
    ) {
      const percent = Math.round((climbed / metres) * 100);
      if (percent !== 0 && Math.abs(percent) <= MAX_GRADE_PERCENT) {
        const bin = bins.get(percent) ?? { seconds: 0, vertical: 0 };
        bin.seconds += seconds;
        bin.vertical += Math.abs(climbed);
        bins.set(percent, bin);
      }
    }
    start = i;
  }
  return [...bins].map(([bin, { seconds, vertical }]) => ({
    kind: 'GRADE',
    bin,
    seconds,
    value: (vertical / seconds) * 3600,
  }));
}

/** A stretch is about flat within this slope, up or down */
const FLAT_GRADE = 0.04;

/**
 * Which samples lie on about flat ground: the run is cut into stretches of
 * about 50 m, their slope read on smoothed altitude, as for the slopes.
 * Null without altitude: a treadmill run is flat all along. Where only a part
 * has none, its slope is unknown and it does not count as flat.
 */
function flatStretches(stream: ActivityStream): boolean[] | null {
  const { time, distance, altitude } = stream;
  if (!time?.length || !distance?.length || !altitude?.length) return null;
  const n = Math.min(time.length, distance.length, altitude.length);
  const smooth = smoothAltitude(altitude.slice(0, n), distance.slice(0, n));
  const flat = new Array<boolean>(time.length).fill(false);
  let start = 0;
  for (let i = 1; i < n; i++) {
    const metres = distance[i] - distance[start];
    if (metres < GRADE_SEGMENT_M && i < n - 1) continue;
    const climbed = climbBetween(smooth, start, i);
    const grade = metres > 0 && climbed !== null ? climbed / metres : 0;
    if (climbed !== null && Math.abs(grade) <= FLAT_GRADE)
      flat.fill(true, start, i);
    start = i;
  }
  return flat;
}

/** Mean heart rate at each output: speed adjusted for slope, or power */
function outputBins(
  stream: ActivityStream,
  kind: 'SPEED' | 'POWER' | 'FLAT_SPEED' | 'FLAT_POWER',
  output: (number | null)[],
  band: (value: number) => number,
  /** Samples to keep; all of them when null */
  keep: boolean[] | null = null,
): ProfileBin[] {
  const { time, heartrate } = stream;
  if (!time?.length || !heartrate?.length) return [];
  const bins = new Map<number, { seconds: number; beats: number }>();
  const n = Math.min(time.length, heartrate.length, output.length);
  for (let i = 0; i < n - 1; i++) {
    const seconds = time[i + 1] - time[i];
    const produced = output[i] ?? 0;
    const heart = heartrate[i] ?? 0;
    if (
      time[i] - time[0] < HEART_RATE_WARMUP_S ||
      !(seconds > 0) ||
      !(heart > 0) ||
      !(produced > 0) ||
      (keep && !keep[i])
    ) {
      continue;
    }
    const key = band(produced);
    const bin = bins.get(key) ?? { seconds: 0, beats: 0 };
    bin.seconds += seconds;
    bin.beats += heart * seconds;
    bins.set(key, bin);
  }
  return [...bins].map(([bin, { seconds, beats }]) => ({
    kind,
    bin,
    seconds,
    value: beats / seconds,
  }));
}

/** Time-weighted mean of a series between two moments */
function meanBetween(
  values: (number | null)[],
  time: number[],
  from: number,
  to: number,
): number | null {
  let sum = 0;
  let weight = 0;
  for (let i = 0; i < Math.min(values.length, time.length) - 1; i++) {
    const value = values[i] ?? 0;
    if (time[i] < from || time[i] >= to || !(value > 0)) continue;
    const seconds = time[i + 1] - time[i];
    if (!(seconds > 0)) continue;
    sum += value * seconds;
    weight += seconds;
  }
  return weight > 0 ? sum / weight : null;
}

/** How much a series moved from the first third of an outing to the last */
function drift(
  kind: ActivityProfileKind,
  values: (number | null)[] | undefined,
  time: number[],
  /** -1 when a drop is what degrades, as for speed */
  sign: 1 | -1,
): ProfileBin[] {
  if (!values?.length) return [];
  const start = time[0];
  const seconds = time[time.length - 1] - start;
  if (seconds < DRIFT_MIN_SECONDS) return [];
  const first = meanBetween(values, time, start, start + seconds / 3);
  const last = meanBetween(values, time, start + (seconds * 2) / 3, Infinity);
  if (!first || !last) return [];
  return [
    { kind, bin: 0, seconds, value: sign * ((last - first) / first) * 100 },
  ];
}

/** Summarises a recording. Slope stays out of a sport it does not shape. */
export function activityProfile(
  stream: ActivityStream,
  sport: string,
): ProfileBin[] {
  const { time, gap, watts, heartrate, stanceTime } = stream;
  const running = RUNNING.has(sport);
  const cycling = supportsCyclingAnalysis(sport, 'profile');
  if (!running && !cycling && !CLIMBING.has(sport)) return [];
  const riding =
    cycling && !!watts?.some((value) => value !== null && value > 0);
  // Heart rate against output only holds on about flat ground: on a slope
  // it follows the climb before, the descent, the walking. The training
  // check compares runs on these stretches alone.
  const flat = running ? flatStretches(stream) : null;
  const powered =
    running && !!watts?.some((value) => value !== null && value > 0);
  return [
    ...gradeBins(stream),
    ...(running && gap
      ? outputBins(stream, 'SPEED', gap, (speed) =>
          Math.floor(speed * 3.6 * SPEED_BANDS_PER_KMH),
        )
      : []),
    ...(running && gap
      ? outputBins(
          stream,
          'FLAT_SPEED',
          gap,
          (speed) => Math.floor(speed * 3.6 * SPEED_BANDS_PER_KMH),
          flat,
        )
      : []),
    ...(powered
      ? outputBins(
          stream,
          'FLAT_POWER',
          watts!,
          (power) => Math.floor(power / POWER_BAND_W),
          flat,
        )
      : []),
    ...(riding
      ? outputBins(stream, 'POWER', watts!, (power) =>
          Math.floor(power / POWER_BAND_W),
        )
      : []),
    ...(time?.length && (running || cycling)
      ? [
          ...(running ? drift('DRIFT_PACE', gap, time, -1) : []),
          ...(running
            ? drift('DRIFT_GROUND_CONTACT', stanceTime, time, 1)
            : []),
          ...(riding ? drift('DRIFT_POWER', watts, time, -1) : []),
          ...drift('DRIFT_HEARTRATE', heartrate, time, 1),
        ]
      : []),
  ];
}
