import { smoothstep } from '../scene/random';
import { ISLAND_HALF_SIZE, type Relief } from './relief';
import { ROAD_HALF_WIDTH, type RoadSegment } from './roads';

/**
 * The ground as a grid of heights: the relief, cut and filled to meet the
 * roads. Everything stands on it (trees, rider, camera), so it is the one
 * source of truth for "how high is the ground here".
 */
export interface Heightfield {
  /** Vertices per side */
  size: number;
  /** m between two vertices */
  cell: number;
  /** World x and z of vertex (0, 0) */
  origin: number;
  heights: Float32Array;
  /** m to the nearest road's centreline, capped at ROAD_REACH */
  roadDistance: Float32Array;
}

/** How far roads reshape the ground, m */
export const ROAD_REACH = 48;
/** The tarmac and its shoulders sit flat on this much ground each side, m */
const FLAT = ROAD_HALF_WIDTH + 1.6;
/** Ground just under the tarmac, so the road never z-fights with it, m */
const UNDER_ROAD = 0.12;

export function buildHeightfield(
  relief: Relief,
  roads: RoadSegment[],
  cell = 6,
): Heightfield {
  const size = Math.round((2 * ISLAND_HALF_SIZE) / cell) + 1;
  const origin = -ISLAND_HALF_SIZE;
  const heights = new Float32Array(size * size);
  for (let j = 0; j < size; j += 1)
    for (let i = 0; i < size; i += 1)
      heights[j * size + i] = relief.height(
        origin + i * cell,
        origin + j * cell,
      );

  // For every vertex near a road: the nearest point of any road, and its height
  const roadDistance = new Float32Array(size * size).fill(ROAD_REACH);
  const roadHeight = new Float32Array(size * size);
  for (const road of roads) {
    for (let k = 0; k + 1 < road.xs.length; k += 1) {
      const ax = road.xs[k];
      const az = road.zs[k];
      const bx = road.xs[k + 1];
      const bz = road.zs[k + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const len2 = dx * dx + dz * dz || 1;
      const i0 = Math.max(
        0,
        Math.floor((Math.min(ax, bx) - ROAD_REACH - origin) / cell),
      );
      const i1 = Math.min(
        size - 1,
        Math.ceil((Math.max(ax, bx) + ROAD_REACH - origin) / cell),
      );
      const j0 = Math.max(
        0,
        Math.floor((Math.min(az, bz) - ROAD_REACH - origin) / cell),
      );
      const j1 = Math.min(
        size - 1,
        Math.ceil((Math.max(az, bz) + ROAD_REACH - origin) / cell),
      );
      for (let j = j0; j <= j1; j += 1)
        for (let i = i0; i <= i1; i += 1) {
          const px = origin + i * cell;
          const pz = origin + j * cell;
          const t = Math.min(
            1,
            Math.max(0, ((px - ax) * dx + (pz - az) * dz) / len2),
          );
          const d = Math.hypot(px - ax - dx * t, pz - az - dz * t);
          const index = j * size + i;
          if (d < roadDistance[index]) {
            roadDistance[index] = d;
            roadHeight[index] = road.ys[k] + (road.ys[k + 1] - road.ys[k]) * t;
          }
        }
    }
  }

  // Cut and fill: flat under the road, then a bank back to the natural
  // ground, wider where it has more to climb (about 1 in 1.6)
  for (let index = 0; index < heights.length; index += 1) {
    const d = roadDistance[index];
    if (d >= ROAD_REACH) continue;
    const target = roadHeight[index] - UNDER_ROAD;
    const natural = heights[index];
    const bank = Math.min(
      ROAD_REACH - FLAT,
      Math.max(6, Math.abs(natural - target) * 1.6),
    );
    const w = 1 - smoothstep(FLAT, FLAT + bank, d);
    heights[index] = natural + (target - natural) * w;
  }

  return { size, cell, origin, heights, roadDistance };
}

/** Ground height at any point, bilinear between the four vertices around it */
export function groundAt(field: Heightfield, x: number, z: number): number {
  const fx = Math.min(
    field.size - 1.001,
    Math.max(0, (x - field.origin) / field.cell),
  );
  const fz = Math.min(
    field.size - 1.001,
    Math.max(0, (z - field.origin) / field.cell),
  );
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const u = fx - i;
  const v = fz - j;
  const h = field.heights;
  const s = field.size;
  const a = h[j * s + i];
  const b = h[j * s + i + 1];
  const c = h[(j + 1) * s + i];
  const d = h[(j + 1) * s + i + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Distance to the nearest road at the nearest vertex, m; ROAD_REACH means far */
export function roadDistanceAt(
  field: Heightfield,
  x: number,
  z: number,
): number {
  const i = Math.round((x - field.origin) / field.cell);
  const j = Math.round((z - field.origin) / field.cell);
  if (i < 0 || j < 0 || i >= field.size || j >= field.size) return ROAD_REACH;
  return field.roadDistance[j * field.size + i];
}
