import { ActivityStream } from '@openathlete/shared';

/** Points in one answer, so a long activity cannot flood an AI's context */
export const MAX_STREAM_POINTS = 2000;

export const STREAM_CHANNELS = [
  'heartrate',
  'altitude',
  'speed',
  'cadence',
  'watts',
  'distance',
] as const;
export type StreamChannel = (typeof STREAM_CHANNELS)[number];

export interface StreamWindow {
  intervalSeconds: number;
  /** Seconds from the start; the whole activity by default */
  fromSeconds?: number;
  toSeconds?: number;
  channels?: readonly StreamChannel[];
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
  return result;
}
