import { fbm, noise2d, rng, smoothstep } from '../scene/random';
import type { Ground } from './ground';
import { KIT } from './render/kit';

/**
 * Where the island's plants and rocks stand. Deterministic from the seed:
 * every rider sees the same tree at the same bend. Trees, bushes and rocks
 * are placed once for the whole island; grass and flowers, far too many to
 * keep, are placed tile by tile around the camera.
 */

export interface Placement {
  /** The model's name in the nature set */
  model: string;
  x: number;
  y: number;
  z: number;
  /** Turn around the vertical, rad */
  rotation: number;
  scale: number;
}

const COMMON = KIT.broadleaf;
const PINES = KIT.pine;
/** Cypresses: the island's vertical touch, along the lowland roads */
const TWISTED = KIT.cypress;
const BUSHES = KIT.bush;
const ROCKS = KIT.rock;

/** Trees keep this far from a road's centreline, m: the verge stays open */
const TREE_ROAD_CLEARANCE = 11;
/** Nothing grows on the harbour's square, kept for the town */
export const HARBOUR = { x: 350, z: 2600, radius: 380 };

export interface Biome {
  /** 0 open meadow to 1 deep forest */
  forest: (x: number, z: number) => number;
  /** Where flowers gather in the meadows, 0 to 1 */
  flowers: (x: number, z: number) => number;
  /** Cultivated plots: lowland, gentle, out of the woods and the town; 0 to 1 */
  farmland: (x: number, z: number, h: number, slope: number) => number;
}

export function createBiome(seed: number): Biome {
  const forestNoise = noise2d(seed + 11);
  const flowerNoise = noise2d(seed + 12);
  const farmNoise = noise2d(seed + 13);
  const forest = (x: number, z: number) =>
    smoothstep(-0.05, 0.3, fbm(forestNoise, x / 650, z / 650, 4));
  return {
    farmland: (x, z, h, slope) => {
      const town = smoothstep(
        HARBOUR.radius,
        HARBOUR.radius + 150,
        Math.hypot(x - HARBOUR.x, z - HARBOUR.z),
      );
      const patchy = smoothstep(
        -0.15,
        0.1,
        fbm(farmNoise, x / 900, z / 900, 3),
      );
      return (
        smoothstep(3, 8, h) *
        (1 - smoothstep(160, 260, h)) *
        (1 - smoothstep(0.1, 0.2, slope)) *
        (1 - smoothstep(0.3, 0.6, forest(x, z))) *
        town *
        patchy
      );
    },
    forest: (x, z) =>
      smoothstep(-0.05, 0.3, fbm(forestNoise, x / 650, z / 650, 4)),
    flowers: (x, z) =>
      smoothstep(0.25, 0.5, fbm(flowerNoise, x / 120, z / 120, 2)),
  };
}

const pick = <T>(list: T[], r: number) =>
  list[Math.floor(r * list.length) % list.length];

export function scatterScenery(
  ground: Ground,
  biome: Biome,
  seed: number,
  /** Buildings: nothing grows on them */
  obstacles: { x: number; z: number }[] = [],
): Placement[] {
  const blocked = new Set(
    obstacles.flatMap((o) => {
      const keys: string[] = [];
      for (let dz = -1; dz <= 1; dz += 1)
        for (let dx = -1; dx <= 1; dx += 1)
          keys.push(
            `${Math.floor(o.x / 12) + dx},${Math.floor(o.z / 12) + dz}`,
          );
      return keys;
    }),
  );
  const random = rng(seed + 21);
  const placements: Placement[] = [];
  const { relief } = ground;
  const half = (relief.size - 1) * relief.cell * 0.5;
  const step = 12;
  for (let z = -half; z < half; z += step)
    for (let x = -half; x < half; x += step) {
      const px = x + random() * step;
      const pz = z + random() * step;
      const r1 = random();
      const r2 = random();
      const r3 = random();
      // The sea first: most of the square is water, and that is cheap to see
      if (ground.macro(px, pz) < 3.5) continue;
      if (Math.hypot(px - HARBOUR.x, pz - HARBOUR.z) < HARBOUR.radius) continue;
      if (blocked.has(`${Math.floor(px / 12)},${Math.floor(pz / 12)}`))
        continue;
      const h = ground.height(px, pz);
      const road = ground.roadDistance(px, pz);
      const slope = ground.slope(px, pz);
      const forest = biome.forest(px, pz);
      // Rocks: scree on steep or high ground, a few in the fields
      const rocky =
        smoothstep(0.45, 0.9, slope) * 0.5 + smoothstep(220, 320, h) * 0.3;
      if (road > 7 && r1 < rocky * 0.35 + 0.004) {
        placements.push({
          model: pick(ROCKS, r2),
          x: px,
          y: h,
          z: pz,
          rotation: r3 * 6.283,
          scale: 0.6 + r2 * 1.4,
        });
        continue;
      }
      if (slope > 0.75 || road < TREE_ROAD_CLEARANCE) {
        // Hedges along the roads
        if (road > 6.5 && road < 13 && r1 < 0.06 && slope < 0.6)
          placements.push({
            model: pick(BUSHES, r2),
            x: px,
            y: h,
            z: pz,
            rotation: r3 * 6.283,
            scale: 0.8 + r2 * 0.6,
          });
        continue;
      }
      // Fields are kept clear; a few bushes mark their hedges
      const farmed = biome.farmland(px, pz, h, slope);
      if (farmed > 0.45) {
        if (r1 < 0.012)
          placements.push({
            model: pick(TWISTED, r2),
            x: px,
            y: h,
            z: pz,
            rotation: r3 * 6.283,
            scale: 0.9 + r2 * 0.3,
          });
        continue;
      }
      // Fewer trees on the heights, none near the summit
      const altitude = 1 - smoothstep(650, 850, h);
      // Mountain flanks are wooded, as on any wet island; meadows stay open
      const flank =
        smoothstep(120, 300, h) * (1 - smoothstep(0.55, 0.8, slope));
      // Woods come in masses, as on a real hillside: dense inside, a thin
      // scatter of lone trees in the meadows
      const wood = Math.max(forest, flank * 0.7);
      const density = (0.012 + smoothstep(0.25, 0.6, wood) * 0.95) * altitude;
      if (r1 > density) {
        if (r1 < density + 0.03 * altitude)
          placements.push({
            model: pick(BUSHES, r2),
            x: px,
            y: h,
            z: pz,
            rotation: r3 * 6.283,
            scale: 0.7 + r2 * 0.6,
          });
        continue;
      }
      // Pines higher up, broadleaves in the lowlands, a few twisted ones on the downs
      const pine = smoothstep(160, 380, h) * 0.85 + (r3 < 0.15 ? 0.2 : 0);
      // Umbrella pines on the low ground near the sea
      const coastal = (1 - smoothstep(25, 90, h)) * 0.45;
      if (r3 < coastal) {
        placements.push({
          model: pick(KIT.parasol, r2),
          x: px,
          y: h - 0.2,
          z: pz,
          rotation: r2 * 6.283,
          scale: 0.9 + random() * 0.3,
        });
        continue;
      }
      const model =
        r2 < pine
          ? pick(PINES, r3)
          : forest < 0.3 && r3 < 0.12
            ? pick(TWISTED, r2)
            : pick(COMMON, r3);
      placements.push({
        model,
        x: px,
        y: h - 0.2,
        z: pz,
        rotation: r2 * 6.283,
        scale: 1.05 + random() * 0.5,
      });
    }
  return placements;
}

/** Side of a tile of grass, m */
export const GROUND_TILE = 32;

/** The grass and flowers of one tile, the same every time it is asked */
export function scatterGroundTile(
  ground: Ground,
  biome: Biome,
  seed: number,
  tileX: number,
  tileZ: number,
): Placement[] {
  const random = rng(
    (seed ^ Math.imul(tileX, 73856093) ^ Math.imul(tileZ, 19349663)) >>> 0,
  );
  const placements: Placement[] = [];
  const step = 1.8;
  const x0 = tileX * GROUND_TILE;
  const z0 = tileZ * GROUND_TILE;
  for (let z = 0; z < GROUND_TILE; z += step)
    for (let x = 0; x < GROUND_TILE; x += step) {
      const px = x0 + x + random() * step;
      const pz = z0 + z + random() * step;
      const r1 = random();
      const r2 = random();
      const r3 = random();
      const h = ground.height(px, pz);
      if (h < 3.2) continue;
      if (ground.roadDistance(px, pz) < 5) continue;
      const slope = ground.slope(px, pz);
      if (slope > 0.7) continue;
      const forest = biome.forest(px, pz);
      const meadow = (1 - forest * 0.6) * (1 - smoothstep(650, 850, h));
      // Thicker on the verges, where the mower never goes
      const verge = 1 - smoothstep(6, 14, ground.roadDistance(px, pz));
      if (r1 > meadow * (0.22 + verge * 0.5)) continue;
      if (biome.farmland(px, pz, h, slope) > 0.5 && verge < 0.2) continue;
      const model =
        r2 < biome.flowers(px, pz) * 0.45
          ? pick(KIT.flowers, r3)
          : pick(KIT.tuft, r3);
      placements.push({
        model,
        x: px,
        y: h,
        z: pz,
        rotation: r3 * 6.283,
        scale: 0.8 + r2 * 0.5,
      });
    }
  return placements;
}

/** Roads lined with trees, as the lowland roads of the south are */
const AVENUES: Record<string, 'plane' | 'cypress'> = {
  'valley-road': 'plane',
  'lake-road': 'plane',
  'vineyard-road': 'cypress',
  'downs-road': 'cypress',
  'back-road': 'plane',
  'pic-approach': 'cypress',
};

export function scatterAvenues(
  ground: Ground,
  roads: {
    edge: { id: string };
    xs: Float32Array;
    zs: Float32Array;
    distances: Float32Array;
  }[],
): Placement[] {
  const placements: Placement[] = [];
  for (const road of roads) {
    const kind = AVENUES[road.edge.id];
    if (!kind) continue;
    const spacing = kind === 'plane' ? 17 : 11;
    let next = 30;
    for (let k = 1; k + 1 < road.xs.length; k += 1) {
      if (road.distances[k] < next) continue;
      next += spacing;
      const tx = road.xs[k + 1] - road.xs[k - 1];
      const tz = road.zs[k + 1] - road.zs[k - 1];
      const length = Math.hypot(tx, tz) || 1;
      for (const side of [1, -1]) {
        const x = road.xs[k] - (tz / length) * side * 8;
        const z = road.zs[k] + (tx / length) * side * 8;
        if (ground.roadDistance(x, z) < 7) continue;
        const h = ground.height(x, z);
        if (h < 3) continue;
        placements.push({
          model:
            kind === 'plane'
              ? KIT.broadleaf[k % KIT.broadleaf.length]
              : KIT.cypress[k % KIT.cypress.length],
          x,
          y: h - 0.2,
          z,
          rotation: k * 1.7,
          scale: kind === 'plane' ? 1.3 : 1.05,
        });
      }
    }
  }
  return placements;
}
