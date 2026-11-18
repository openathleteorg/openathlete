import type { BakedStream } from './streams';

/**
 * The baked island: what scripts/world-island-bake.ts computes from the
 * plan (the relief shaped around the roads, the roads with their heights)
 * and how the app reads it back.
 */

export const ISLAND_SEED = 20261117;
/** m between two samples of the baked relief */
export const MACRO_CELL = 20;
/** Heights are stored as (h + OFFSET) × SCALE in 16 bits: 5 cm steps, -50 to 3226 m */
const MACRO_OFFSET = 50;
const MACRO_SCALE = 20;

export interface BakedRoads {
  size: number;
  cell: number;
  origin: number;
  /** Each road's samples, x, z and height interleaved, in metres */
  roads: Record<string, number[]>;
  /** The streams, traced from the relief once it is shaped */
  streams?: BakedStream[];
}

export interface BakedRelief {
  size: number;
  cell: number;
  origin: number;
  heights: Float32Array;
}

export function encodeRelief(heights: Float32Array): Uint8Array {
  const encoded = new Uint16Array(heights.length);
  for (let k = 0; k < heights.length; k += 1)
    encoded[k] = Math.round(
      Math.min(65535, Math.max(0, (heights[k] + MACRO_OFFSET) * MACRO_SCALE)),
    );
  return new Uint8Array(encoded.buffer);
}

export function decodeRelief(
  buffer: ArrayBuffer,
  meta: Omit<BakedRelief, 'heights'>,
): BakedRelief {
  const encoded = new Uint16Array(buffer);
  const heights = new Float32Array(encoded.length);
  for (let k = 0; k < encoded.length; k += 1)
    heights[k] = encoded[k] / MACRO_SCALE - MACRO_OFFSET;
  return { ...meta, heights };
}

/** Fetches the baked island from the app's static files */
export async function fetchBaked(
  base = '/world/island',
): Promise<{ relief: BakedRelief; roads: BakedRoads }> {
  const [bin, json] = await Promise.all([
    fetch(`${base}/relief.bin`).then((r) => r.arrayBuffer()),
    fetch(`${base}/roads.json`).then((r) => r.json() as Promise<BakedRoads>),
  ]);
  return { relief: decodeRelief(bin, json), roads: json };
}
