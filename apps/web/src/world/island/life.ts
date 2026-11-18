import { rng, smoothstep } from '../scene/random';
import type { Ground } from './ground';
import { CROP, type Land, PARCEL_GRID, ParcelShape } from './land';
import { NODES, type PlanNode } from './plan';
import { FAUNA } from './render/fauna';
import { ROAD_HALF_WIDTH, type RoadSegment } from './roads';
import type { Placement } from './scatter';

/**
 * Who lives on the island: flocks of sheep in the pastures and on the
 * alpine grass, cows in the damp meadows, goats on the garrigue, and on
 * race days fans lining the last few hundred metres to every col.
 * Placed where a rider sees them: near the roads.
 */

/** Herds keep to fields this close to a road, m */
const HERD_REACH = 260;

/** A herd around a point: animals loosely together, grazing every which way */
function herd(
  ground: Ground,
  out: Placement[],
  names: string[],
  x: number,
  z: number,
  count: number,
  spread: number,
  random: () => number,
  fits: (x: number, z: number) => boolean,
) {
  for (let a = 0; a < count; a += 1) {
    const angle = random() * Math.PI * 2;
    const r = spread * Math.sqrt(random());
    const px = x + Math.cos(angle) * r;
    const pz = z + Math.sin(angle) * r;
    if (!fits(px, pz)) continue;
    // Not on top of another
    if (out.some((p) => Math.hypot(p.x - px, p.z - pz) < 2.2)) continue;
    out.push({
      model: names[Math.floor(random() * names.length)],
      x: px,
      y: ground.height(px, pz),
      z: pz,
      rotation: random() * Math.PI * 2,
      scale: 0.92 + random() * 0.16,
    });
  }
}

export function scatterHerds(
  ground: Ground,
  land: Land,
  seed: number,
): Placement[] {
  const out: Placement[] = [];
  const random = rng(seed + 71);
  const half = PARCEL_GRID / 2;
  // In the pastures: sheep on the dry ones, cows where it is green
  for (let j = -half; j < half; j += 1)
    for (let i = -half; i < half; i += 1) {
      if (land.cropOf(i, j) !== CROP.pasture) continue;
      const roll = random();
      if (roll > 0.55) continue;
      const shape = new ParcelShape(i, j);
      const [sx, sz] = shape.seed;
      if (land.roadReach(sx, sz) > HERD_REACH) continue;
      const fits = (x: number, z: number) =>
        shape.edge(x, z) > 3 &&
        ground.roadDistance(x, z) > 9 &&
        (ground.nearestStream(x, z)?.distance ?? 99) > 10;
      const cows = land.cover(sx, sz).moisture > 0.5 && roll < 0.3;
      herd(
        ground,
        out,
        cows ? FAUNA.cow : FAUNA.sheep,
        sx,
        sz,
        cows ? 3 + Math.floor(random() * 4) : 6 + Math.floor(random() * 10),
        cows ? 22 : 16,
        random,
        fits,
      );
    }
  // On the open land: goats on the garrigue, sheep on the alpine grass,
  // in sight of the roads
  const half2 = (ground.relief.size - 1) * ground.relief.cell * 0.5;
  for (let z = -half2; z < half2; z += 180)
    for (let x = -half2; x < half2; x += 180) {
      const px = x + random() * 180;
      const pz = z + random() * 180;
      const roll = random();
      const h = ground.macro(px, pz);
      if (h < 20) continue;
      if (land.roadReach(px, pz) > 140) continue;
      if (land.cropAt(px, pz).crop !== CROP.none) continue;
      const cover = land.cover(px, pz);
      if (cover.wood > 0.4 || cover.rock > 0.5) continue;
      const fits = (x: number, z: number) =>
        ground.roadDistance(x, z) > 9 &&
        land.slope(x, z) < 0.5 &&
        land.cropAt(x, z).crop === CROP.none;
      if (cover.alpine > 0.5 && roll < 0.35)
        herd(
          ground,
          out,
          FAUNA.sheep,
          px,
          pz,
          8 + Math.floor(random() * 12),
          22,
          random,
          fits,
        );
      else if (cover.scrub > 0.5 && roll < 0.12)
        herd(
          ground,
          out,
          FAUNA.goat,
          px,
          pz,
          4 + Math.floor(random() * 5),
          14,
          random,
          fits,
        );
    }
  return out;
}

/**
 * Fans at the tops of the cols: thick at the summit, thinning out down
 * the last 400 m, on both sides of the road, facing it.
 */
export function scatterFans(
  ground: Ground,
  roads: RoadSegment[],
  nodeAt: (node: PlanNode) => [number, number],
  seed: number,
): Placement[] {
  const out: Placement[] = [];
  const random = rng(seed + 81);
  for (const node of NODES) {
    if (node.place !== 'col') continue;
    const [cx, cz] = nodeAt(node);
    for (const road of roads) {
      const ends =
        road.edge.to === node.id ? 1 : road.edge.from === node.id ? 0 : -1;
      if (ends < 0) continue;
      const n = road.xs.length;
      for (let k = 1; k + 1 < n; k += 1) {
        const fromTop = ends
          ? road.distances[n - 1] - road.distances[k]
          : road.distances[k];
        if (fromTop > 420 || fromTop < 18) continue;
        // Crowded at the top, scattered lower down
        const density = 0.95 * (1 - smoothstep(20, 380, fromTop)) + 0.06;
        const tx = road.xs[k + 1] - road.xs[k - 1];
        const tz = road.zs[k + 1] - road.zs[k - 1];
        const length = Math.hypot(tx, tz) || 1;
        for (const side of [1, -1]) {
          if (random() > density) continue;
          const nx = (-tz / length) * side;
          const nz = (tx / length) * side;
          const offset =
            ROAD_HALF_WIDTH + 1.6 + random() * (fromTop < 80 ? 4 : 1.5);
          const along = (random() - 0.5) * 2;
          const x = road.xs[k] + nx * offset + (tx / length) * along;
          const z = road.zs[k] + nz * offset + (tz / length) * along;
          // Not on the col's own square, where the arch and the sign stand
          if (Math.hypot(x - cx, z - cz) < 14) continue;
          if (ground.slope(x, z) > 0.6) continue;
          if (out.some((p) => Math.hypot(p.x - x, p.z - z) < 0.9)) continue;
          out.push({
            model:
              FAUNA.spectator[Math.floor(random() * FAUNA.spectator.length)],
            x,
            y: ground.height(x, z),
            z,
            // Facing the road, give or take
            rotation: Math.atan2(-nx, -nz) + (random() - 0.5) * 0.7,
            scale: 0.94 + random() * 0.12,
          });
        }
      }
    }
  }
  return out;
}
