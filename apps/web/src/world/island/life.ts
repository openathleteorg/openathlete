import { rng, smoothstep } from '../scene/random';
import type { Ground } from './ground';
import { CROP, type Land, PARCEL_GRID, ParcelShape } from './land';
import { NODES, type PlanNode } from './plan';
import { FAUNA } from './render/fauna';
import { ROAD_HALF_WIDTH, type RoadSegment } from './roads';
import type { Placement } from './scatter';
import type { Villages } from './villages';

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
        !land.underLake(x, z) &&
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
  // The start, on the harbour's seafront: a crowd both sides of the road
  // round the start arch (see structures.ts, 40 m out), thickest at it
  const start = roads.find(
    (road) => road.edge.from === 'harbour' || road.edge.to === 'harbour',
  );
  if (start) {
    const n = start.xs.length;
    const fromHarbour = (k: number) =>
      start.edge.from === 'harbour'
        ? start.distances[k]
        : start.distances[n - 1] - start.distances[k];
    for (let k = 1; k + 1 < n; k += 1) {
      const s = fromHarbour(k);
      if (s < 16 || s > 110) continue;
      // Clear of the arch's feet and guy ropes
      if (Math.abs(s - 40) < 4) continue;
      const density = 0.95 - smoothstep(45, 110, s) * 0.6;
      const tx = start.xs[k + 1] - start.xs[k - 1];
      const tz = start.zs[k + 1] - start.zs[k - 1];
      const length = Math.hypot(tx, tz) || 1;
      for (const side of [1, -1])
        for (let row = 0; row < 2; row += 1) {
          if (random() > density * (row ? 0.6 : 1)) continue;
          const nx = (-tz / length) * side;
          const nz = (tx / length) * side;
          const offset = ROAD_HALF_WIDTH + 1.5 + row * 1.1 + random() * 0.6;
          const along = (random() - 0.5) * 2;
          const x = start.xs[k] + nx * offset + (tx / length) * along;
          const z = start.zs[k] + nz * offset + (tz / length) * along;
          if (ground.macro(x, z) < 1.5 || ground.slope(x, z) > 0.4) continue;
          if (ground.onPad(x, z, 0.3)) continue;
          if (out.some((p) => Math.hypot(p.x - x, p.z - z) < 0.9)) continue;
          out.push({
            model:
              FAUNA.spectator[Math.floor(random() * FAUNA.spectator.length)],
            x,
            y: ground.height(x, z),
            z,
            rotation: Math.atan2(-nx, -nz) + (random() - 0.5) * 0.7,
            scale: 0.94 + random() * 0.12,
          });
        }
    }
  }
  return out;
}

/**
 * The villagers: out on the pavements, alone or two together, most of them
 * turned to watch the riders go by, and a few more at the cafés'
 * terraces. A street with people in it is a village; without, a set.
 */
export function scatterVillagers(
  ground: Ground,
  villages: Pick<Villages, 'pavements' | 'props'>,
  seed: number,
): Placement[] {
  const out: Placement[] = [];
  const random = rng(seed + 97);
  const person = (x: number, z: number, rotation: number) => {
    if (out.some((p) => Math.hypot(p.x - x, p.z - z) < 0.7)) return;
    out.push({
      model: FAUNA.spectator[Math.floor(random() * FAUNA.spectator.length)],
      x,
      y: ground.height(x, z),
      z,
      rotation,
      scale: 0.92 + random() * 0.14,
    });
  };
  for (const line of villages.pavements) {
    let next = 2 + random() * 8;
    let walked = 0;
    for (let i = 0; i + 1 < line.length; i += 1) {
      const [ax, , az] = line[i];
      const [bx, , bz] = line[i + 1];
      const span = Math.hypot(bx - ax, bz - az);
      if (span < 1e-3) continue;
      const tx = (bx - ax) / span;
      const tz = (bz - az) / span;
      // The pavement's side of the kerb: away from the road
      let nx = -tz;
      let nz = tx;
      if (
        ground.roadDistance(ax + nx, az + nz) <
        ground.roadDistance(ax - nx, az - nz)
      ) {
        nx = -nx;
        nz = -nz;
      }
      while (walked + span >= next) {
        const t = (next - walked) / span;
        // The line runs down the pavement's middle: a metre either side
        // is the kerb or the house fronts
        const across = -0.5 + random() * 0.9;
        const x = ax + (bx - ax) * t + nx * across;
        const z = az + (bz - az) * t + nz * across;
        // Most watch the road; some walk along, or talk in twos
        const watching = random() < 0.65;
        const along = Math.atan2(tx, tz) + (random() < 0.5 ? Math.PI : 0);
        person(
          x,
          z,
          watching ? Math.atan2(-nx, -nz) + (random() - 0.5) * 0.8 : along,
        );
        if (random() < 0.25) {
          const fx = x + tx * 0.75;
          const fz = z + tz * 0.75;
          person(fx, fz, Math.atan2(x - fx, z - fz));
        }
        next += 5 + random() * 9;
      }
      walked += span;
    }
  }
  // A few at each café's tables
  for (const prop of villages.props) {
    if (!prop.model.startsWith('Cafe_')) continue;
    const count = 2 + Math.floor(random() * 3);
    for (let n = 0; n < count; n += 1) {
      const angle = random() * Math.PI * 2;
      const r = 2 + random() * 2.5;
      const x = prop.x + Math.cos(angle) * r;
      const z = prop.z + Math.sin(angle) * r;
      person(x, z, Math.atan2(prop.x - x, prop.z - z) + (random() - 0.5));
    }
  }
  return out;
}
