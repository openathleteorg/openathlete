import { ActivityStream, isValidGpsPoint } from '@openathlete/shared';

/** Points in one answer, so a long activity cannot flood an AI's context */
export const MAX_STREAM_POINTS = 2000;

export const STREAM_CHANNELS = [
  'heartrate',
  'altitude',
  'speed',
  'cadence',
  'watts',
  'distance',
  'stanceTime',
  'verticalOscillation',
  'verticalRatio',
  'stepLength',
  'respiration',
] as const;
export type StreamChannel = (typeof STREAM_CHANNELS)[number];

/** [latitude, longitude] in degrees */
export type GpsPoint = [number, number];

export interface StreamWindow {
  intervalSeconds: number;
  /** Seconds from the start; the whole activity by default */
  fromSeconds?: number;
  toSeconds?: number;
  channels?: readonly StreamChannel[];
  /** Adds the route, which no default includes */
  position?: boolean;
}

export interface AveragedStreams {
  /** May be wider than asked, to stay within MAX_STREAM_POINTS */
  intervalSeconds: number;
  fromSeconds: number;
  toSeconds: number;
  /** Start of each interval, in seconds from the start */
  t: number[];
  /** Means over each interval, null when it holds no sample */
  heartrate?: (number | null)[];
  altitude?: (number | null)[];
  /** m/s */
  speed?: (number | null)[];
  cadence?: (number | null)[];
  watts?: (number | null)[];
  /** Metres covered at the end of each interval */
  distance?: (number | null)[];
  /** Ground contact time in ms, over the samples that hold one: not long walks */
  stanceTime?: (number | null)[];
  /** mm */
  verticalOscillation?: (number | null)[];
  /** % */
  verticalRatio?: (number | null)[];
  /** mm */
  stepLength?: (number | null)[];
  /** Breaths per minute */
  respiration?: (number | null)[];
  /** The point recorded nearest the middle of each interval */
  position?: (GpsPoint | null)[];
}

type Samples = readonly (number | null | undefined)[];

const finite = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * Averages an activity's streams over fixed intervals, for the whole
 * activity or a window of it. A sample holds until the next one and weighs
 * that long, as the other stream helpers count it, so a watch that records
 * every few seconds is not outweighed by one that records every second.
 * Time under a timer pause counts for nothing: a stop cannot drag a mean
 * down, and an interval spent stopped is null.
 */
export function averageStreams(
  stream: ActivityStream,
  window: StreamWindow,
): AveragedStreams | null {
  const time = stream.time;
  if (!time?.length || !time.every(finite)) return null;

  const origin = time[0];
  const end = time[time.length - 1] - origin;
  const from = Math.min(Math.max(window.fromSeconds ?? 0, 0), end);
  const to = Math.min(Math.max(window.toSeconds ?? end, from), end);
  const span = to - from;
  const asked = Math.max(1, Math.round(window.intervalSeconds));
  // Wider rather than refused: the caller still gets the whole window
  const interval =
    span / asked > MAX_STREAM_POINTS
      ? Math.ceil(span / MAX_STREAM_POINTS)
      : asked;
  const count = Math.max(1, Math.ceil(span / interval));
  const t = Array.from({ length: count }, (_, k) => from + k * interval);
  const paused = (i: number) => stream.timerPaused?.[i] === 1;

  const mean = (values: Samples | undefined, keep: (v: number) => boolean) => {
    if (!values?.length) return undefined;
    const sum = new Float64Array(count);
    const weight = new Float64Array(count);
    const n = Math.min(time.length, values.length);
    for (let i = 0; i < n - 1; i++) {
      const value = values[i];
      if (paused(i) || !finite(value) || !keep(value)) continue;
      const a = Math.max(time[i] - origin, from);
      const b = Math.min(time[i + 1] - origin, to);
      if (!(b > a)) continue;
      // A sample may span several intervals when zoomed in
      for (let k = Math.floor((a - from) / interval); k < count; k++) {
        const start = from + k * interval;
        const overlap = Math.min(b, start + interval) - Math.max(a, start);
        if (overlap > 0) {
          sum[k] += value * overlap;
          weight[k] += overlap;
        }
        if (start + interval >= b) break;
      }
    }
    if (!weight.some((w) => w > 0)) return undefined;
    return Array.from(sum, (s, k) => (weight[k] > 0 ? s / weight[k] : null));
  };

  const distanceAtEnds = (values: Samples | undefined) => {
    if (!values?.length || !values.some(finite)) return undefined;
    const n = Math.min(time.length, values.length);
    const result: (number | null)[] = [];
    let j = 0;
    let last: number | null = null;
    for (let k = 0; k < count; k++) {
      const close = Math.min(from + (k + 1) * interval, to);
      while (j < n && time[j] - origin <= close) {
        const value = values[j];
        if (finite(value)) last = value;
        j++;
      }
      result.push(last);
    }
    return result;
  };

  // A mean of coordinates through a bend lands off the track: each interval
  // keeps the real point recorded nearest its middle instead
  const nearestPoints = (points: ActivityStream['latlng']) => {
    if (!points?.length) return undefined;
    const n = Math.min(time.length, points.length);
    const result: (GpsPoint | null)[] = [];
    let i = 0;
    for (let k = 0; k < count; k++) {
      const start = from + k * interval;
      const close = Math.min(start + interval, to);
      const middle = (start + close) / 2;
      // The last interval keeps a sample on the window's end
      const inside = (s: number) =>
        s < close || (k === count - 1 && s <= close);
      while (i < n && time[i] - origin < start) i++;
      let best: GpsPoint | null = null;
      let gap = Infinity;
      for (; i < n && inside(time[i] - origin); i++) {
        const point = points[i];
        const off = Math.abs(time[i] - origin - middle);
        if (!paused(i) && isValidGpsPoint(point) && off < gap) {
          best = [point[0], point[1]];
          gap = off;
        }
      }
      result.push(best);
    }
    return result.some(Boolean) ? result : undefined;
  };

  // Speed recorded by the device, or read off the distance between samples
  const speed =
    stream.speed ??
    (stream.distance
      ? stream.distance.map((d, i) => {
          const next = stream.distance?.[i + 1];
          const dt = time[i + 1] - time[i];
          return finite(next) && finite(d) && dt > 0 ? (next - d) / dt : null;
        })
      : undefined);

  const all: Record<StreamChannel, () => (number | null)[] | undefined> = {
    heartrate: () => mean(stream.heartrate, (v) => v > 0),
    altitude: () => mean(stream.altitude, () => true),
    speed: () => mean(speed, (v) => v >= 0),
    cadence: () => mean(stream.cadence, (v) => v > 0),
    watts: () => mean(stream.watts, (v) => v >= 0),
    distance: () => distanceAtEnds(stream.distance),
    // Null through a walk of over 15 s (a minute for respiration), which the
    // mean skips rather than counts as zero; the import bridges shorter gaps
    stanceTime: () => mean(stream.stanceTime, (v) => v > 0),
    verticalOscillation: () => mean(stream.verticalOscillation, (v) => v > 0),
    verticalRatio: () => mean(stream.verticalRatio, (v) => v > 0),
    stepLength: () => mean(stream.stepLength, (v) => v > 0),
    respiration: () => mean(stream.respiration, (v) => v > 0),
  };

  const result: AveragedStreams = {
    intervalSeconds: interval,
    fromSeconds: from,
    toSeconds: to,
    t,
  };
  for (const channel of window.channels ?? STREAM_CHANNELS) {
    const values = all[channel]();
    if (values) result[channel] = values;
  }
  if (window.position) {
    const position = nearestPoints(stream.latlng);
    if (position) result.position = position;
  }
  return result;
}
