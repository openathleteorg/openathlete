/**
 * Bakes the island from its plan: the relief on a 20 m grid, shaped around
 * the roads, every road's line and heights, and the streams the relief
 * drains into. Seconds of work, done when
 * the plan changes rather than on every load.
 *
 * Usage: pnpm --filter @openathlete/web exec tsx scripts/world-island-bake.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type BakedRoads,
  ISLAND_SEED,
  MACRO_CELL,
  encodeRelief,
} from '../src/world/island/baked';
import { ISLAND_HALF_SIZE, createRelief } from '../src/world/island/relief';
import { buildRoads } from '../src/world/island/roads';
import { clearUnderRoads, traceStreams } from '../src/world/island/streams';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../public/world/island');
mkdirSync(out, { recursive: true });

let started = performance.now();
const lap = (label: string) => {
  console.log(`${label} ${Math.round(performance.now() - started)} ms`);
  started = performance.now();
};

const relief = createRelief(ISLAND_SEED);
const roads = buildRoads(relief);
lap('roads');

const size = Math.round((2 * ISLAND_HALF_SIZE) / MACRO_CELL) + 1;
const origin = -ISLAND_HALF_SIZE;
const heights = new Float32Array(size * size);
for (let j = 0; j < size; j += 1)
  for (let i = 0; i < size; i += 1)
    heights[j * size + i] = relief.height(
      origin + i * MACRO_CELL,
      origin + j * MACRO_CELL,
    );
lap(`relief ${size}²`);

/**
 * The land shaped around the roads: near a road, the ground becomes a
 * weighted mean of the nearby road heights (so the slope between two legs
 * of a serpentine is smooth), blending back into the natural relief.
 * Mountain roads reach further: the mountain is modelled around them.
 */
const REACH = { graded: 170, terrain: 70 };
const BUCKET = 50;
/** m either side of a road the land lies level with it */
const FLAT = 24;
const buckets = new Map<
  string,
  { x: number; z: number; y: number; reach: number }[]
>();
/** The most a cutting or an embankment rises over its run: 1 in 2.6 */
const BANK = 2.6;
const MAX_REACH = 320;
for (const road of roads) {
  const base = road.edge.profile === 'graded' ? REACH.graded : REACH.terrain;
  for (let k = 0; k < road.xs.length; k += 2) {
    // Where the road runs well above or below the land, the land is
    // shaped further out, so the bank is a slope and not a cliff
    const natural = relief.height(road.xs[k], road.zs[k]);
    const mismatch = Math.abs(road.ys[k] - natural);
    const reach = Math.min(MAX_REACH, Math.max(base, FLAT + mismatch * BANK));
    const key = `${Math.floor(road.xs[k] / BUCKET)},${Math.floor(road.zs[k] / BUCKET)}`;
    const list = buckets.get(key) ?? [];
    list.push({ x: road.xs[k], z: road.zs[k], y: road.ys[k], reach });
    buckets.set(key, list);
  }
}
const span = Math.ceil(MAX_REACH / BUCKET);
for (let j = 0; j < size; j += 1)
  for (let i = 0; i < size; i += 1) {
    const x = origin + i * MACRO_CELL;
    const z = origin + j * MACRO_CELL;
    const bx = Math.floor(x / BUCKET);
    const bz = Math.floor(z / BUCKET);
    let weight = 0;
    let sum = 0;
    let influence = 0;
    for (let dz = -span; dz <= span; dz += 1)
      for (let dx = -span; dx <= span; dx += 1) {
        const list = buckets.get(`${bx + dx},${bz + dz}`);
        if (!list) continue;
        for (const s of list) {
          const d = Math.hypot(s.x - x, s.z - z);
          if (d > s.reach) continue;
          const w = 1 / (d * d + 100);
          weight += w;
          sum += w * s.y;
          // Level with the road for a few metres either side (a verge, a
          // village's square), then easing back into the land
          const t = Math.max(0, (d - FLAT) / (s.reach - FLAT));
          influence = Math.max(influence, 1 - t * t * (3 - 2 * t));
        }
      }
    if (weight > 0) {
      const index = j * size + i;
      heights[index] += (sum / weight - 0.3 - heights[index]) * influence;
    }
  }
lap('shaped around the roads');

// Each stream under the roads, never over them: its bed dug down at
// every crossing (see clearUnderRoads)
const streams = clearUnderRoads(
  traceStreams(heights, size, MACRO_CELL, origin, roads),
  roads,
);
lap(`${streams.length} streams`);

writeFileSync(resolve(out, 'relief.bin'), encodeRelief(heights));
const baked: BakedRoads = {
  size,
  cell: MACRO_CELL,
  origin,
  roads: Object.fromEntries(
    roads.map((road) => [
      road.edge.id,
      Array.from(road.xs, (x, k) => [
        // To the centimetre: rounder, a road's line would wobble
        Math.round(x * 100) / 100,
        Math.round(road.zs[k] * 100) / 100,
        Math.round(road.ys[k] * 100) / 100,
      ]).flat(),
    ]),
  ),
  streams,
};
writeFileSync(resolve(out, 'roads.json'), JSON.stringify(baked));
lap('written');
