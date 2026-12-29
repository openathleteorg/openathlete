import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { constants, zstdCompress, zstdDecompress } from 'node:zlib';

import type { ActivityStream } from '@openathlete/shared';

/** Version of the packing below, stored with each recording */
export const STREAM_FORMAT = 1;

/**
 * Decimals kept per channel, finer than any sensor: 1e-6 degree is 11 cm. A
 * channel absent from here is kept exactly as it is.
 */
const DECIMALS: Partial<Record<string, number>> = {
  time: 3,
  distance: 2,
  altitude: 2,
  latlng: 6,
  speed: 3,
  timerPaused: 0,
  heartrate: 3,
  cadence: 3,
  watts: 3,
  temp: 3,
  gap: 3,
  norm: 3,
  verticalOscillation: 3,
  stepLength: 3,
  verticalRatio: 3,
  respiration: 3,
  stanceTime: 3,
  leftRightBalance: 0,
};

/** Differences between neighbours, in units of the last decimal kept */
type Deltas = (number | null)[];
type PackedChannel =
  | { p: number; d: Deltas }
  | { p: number; lat: Deltas; lon: Deltas }
  | { raw: unknown[] };

export interface PackedStream {
  format: number;
  data: Uint8Array<ArrayBuffer>;
  sha256: string;
  size: number;
  channels: string[];
}

const compress = promisify(zstdCompress);
const decompress = promisify(zstdDecompress);

export const sha256Of = (data: Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');

/** Null when a value is not a number this can hold: the channel stays raw */
function toDeltas(values: unknown[], decimals: number): Deltas | null {
  const scale = 10 ** decimals;
  const deltas: Deltas = new Array(values.length);
  let previous = 0;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    // JSON has no NaN nor Infinity: they were already stored as null
    if (value === null || (typeof value === 'number' && !isFinite(value))) {
      deltas[i] = null;
      continue;
    }
    if (typeof value !== 'number') return null;
    const scaled = Math.round(value * scale);
    if (!Number.isSafeInteger(scaled)) return null;
    deltas[i] = scaled - previous;
    previous = scaled;
  }
  return deltas;
}

function fromDeltas(deltas: Deltas, decimals: number): (number | null)[] {
  const scale = 10 ** decimals;
  let current = 0;
  return deltas.map((delta) => {
    if (delta === null) return null;
    current += delta;
    return current / scale;
  });
}

/** A position, or [] where the GPS had none */
const isPoint = (value: unknown): value is [number, number] | [] =>
  Array.isArray(value) &&
  (value.length === 0 ||
    (value.length === 2 && value.every((part) => Number.isFinite(part))));

function packChannel(name: string, values: unknown[]): PackedChannel {
  const p = DECIMALS[name];
  if (p === undefined) return { raw: values };
  if (name === 'latlng') {
    if (!values.every(isPoint)) return { raw: values };
    const lat = toDeltas(
      values.map((point) => point[0] ?? null),
      p,
    );
    const lon = toDeltas(
      values.map((point) => point[1] ?? null),
      p,
    );
    return lat && lon ? { p, lat, lon } : { raw: values };
  }
  const d = toDeltas(values, p);
  return d ? { p, d } : { raw: values };
}

function unpackChannel(channel: PackedChannel): unknown[] {
  if ('raw' in channel) return channel.raw;
  if ('d' in channel) return fromDeltas(channel.d, channel.p);
  const lon = fromDeltas(channel.lon, channel.p);
  return fromDeltas(channel.lat, channel.p).map((lat, i) =>
    lat === null ? [] : [lat, lon[i]],
  );
}

/** About five times smaller than the JSON column PostgreSQL compressed */
export async function packStream(
  stream: ActivityStream,
): Promise<PackedStream> {
  const packed: Record<string, PackedChannel> = {};
  for (const [name, values] of Object.entries(stream) as [
    string,
    unknown[] | undefined,
  ][]) {
    if (values?.length) packed[name] = packChannel(name, values);
  }
  const data = new Uint8Array(
    await compress(Buffer.from(JSON.stringify(packed)), {
      params: { [constants.ZSTD_c_compressionLevel]: 9 },
    }),
  );
  return {
    format: STREAM_FORMAT,
    data,
    sha256: sha256Of(data),
    size: data.length,
    channels: Object.keys(packed),
  };
}

/** The first difference beyond the precision kept, or null */
export function streamDifference(
  original: ActivityStream,
  unpacked: ActivityStream,
): string | null {
  const before = original as Record<string, unknown[] | undefined>;
  const after = unpacked as Record<string, unknown[] | undefined>;
  for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
    // An empty channel is not kept
    const a = before[name] ?? [];
    const b = after[name] ?? [];
    if (a.length !== b.length)
      return `${name} has ${b.length} values instead of ${a.length}`;
    const tolerance = 0.5001 * 10 ** -(DECIMALS[name] ?? Infinity);
    const index = a.findIndex((value, i) => !isClose(value, b[i], tolerance));
    if (index !== -1) return `${name}[${index}]`;
  }
  return null;
}

function isClose(a: unknown, b: unknown, tolerance: number): boolean {
  if (typeof a === 'number' && typeof b === 'number')
    return Math.abs(a - b) <= tolerance;
  if (Array.isArray(a) && Array.isArray(b))
    return (
      a.length === b.length && a.every((v, i) => isClose(v, b[i], tolerance))
    );
  return JSON.stringify(a) === JSON.stringify(b);
}

export async function unpackStream(
  data: Uint8Array,
  format: number,
): Promise<ActivityStream> {
  if (format !== STREAM_FORMAT)
    throw new Error(`Unknown recording format ${format}`);
  const packed = JSON.parse(
    (await decompress(data)).toString('utf8'),
  ) as Record<string, PackedChannel>;
  return Object.fromEntries(
    Object.entries(packed).map(([name, channel]) => [
      name,
      unpackChannel(channel),
    ]),
  );
}
