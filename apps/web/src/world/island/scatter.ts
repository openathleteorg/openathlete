import { fbm, noise2d, rng, smoothstep } from '../scene/random';
import { type Heightfield, groundAt, roadDistanceAt } from './heightfield';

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

const COMMON = [
  'CommonTree_1',
  'CommonTree_2',
  'CommonTree_3',
  'CommonTree_4',
  'CommonTree_5',
];
const PINES = ['Pine_1', 'Pine_2', 'Pine_3', 'Pine_4', 'Pine_5'];
const TWISTED = ['TwistedTree_1', 'TwistedTree_3'];
const BUSHES = ['Bush_Common', 'Bush_Common_Flowers'];
const ROCKS = ['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'];

/** Trees keep this far from a road's centreline, m: the verge stays open */
const TREE_ROAD_CLEARANCE = 11;
/** Nothing grows on the harbour's square, kept for the village */
export const HARBOUR = { x: 0, z: 1440, radius: 220 };

export interface Biome {
  /** 0 open meadow to 1 deep forest */
  forest: (x: number, z: number) => number;
  /** Where flowers gather in the meadows, 0 to 1 */
  flowers: (x: number, z: number) => number;
}

export function createBiome(seed: number): Biome {
  const forestNoise = noise2d(seed + 11);
  const flowerNoise = noise2d(seed + 12);
  return {
    forest: (x, z) =>
      smoothstep(-0.05, 0.3, fbm(forestNoise, x / 650, z / 650, 4)),
    flowers: (x, z) =>
      smoothstep(0.25, 0.5, fbm(flowerNoise, x / 120, z / 120, 2)),
  };
}

/** Ground slope at a point, as rise over run */
export function slopeAt(field: Heightfield, x: number, z: number): number {
  const e = field.cell;
  const dx = groundAt(field, x + e, z) - groundAt(field, x - e, z);
  const dz = groundAt(field, x, z + e) - groundAt(field, x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

const pick = <T>(list: T[], r: number) =>
  list[Math.floor(r * list.length) % list.length];

export function scatterScenery(
  field: Heightfield,
  biome: Biome,
  seed: number,
): Placement[] {
  const random = rng(seed + 21);
  const placements: Placement[] = [];
  const half = (field.size - 1) * field.cell * 0.5;
  const step = 10;
  for (let z = -half; z < half; z += step)
    for (let x = -half; x < half; x += step) {
      const px = x + random() * step;
      const pz = z + random() * step;
      const r1 = random();
      const r2 = random();
      const r3 = random();
      const h = groundAt(field, px, pz);
      if (h < 3.5) continue;
      if (Math.hypot(px - HARBOUR.x, pz - HARBOUR.z) < HARBOUR.radius) continue;
      const road = roadDistanceAt(field, px, pz);
      const slope = slopeAt(field, px, pz);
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
      // Fewer trees on the heights, none near the summit
      const altitude = 1 - smoothstep(230, 320, h);
      const density = (0.03 + forest * 0.8) * altitude;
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
      const pine = smoothstep(70, 170, h) * 0.85 + (r3 < 0.15 ? 0.2 : 0);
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
        scale: 0.75 + random() * 0.55,
      });
    }
  return placements;
}

/** Side of a tile of grass, m */
export const GROUND_TILE = 32;

/** The grass and flowers of one tile, the same every time it is asked */
export function scatterGroundTile(
  field: Heightfield,
  biome: Biome,
  seed: number,
  tileX: number,
  tileZ: number,
): Placement[] {
  const random = rng(
    (seed ^ Math.imul(tileX, 73856093) ^ Math.imul(tileZ, 19349663)) >>> 0,
  );
  const placements: Placement[] = [];
  const step = 2.4;
  const x0 = tileX * GROUND_TILE;
  const z0 = tileZ * GROUND_TILE;
  for (let z = 0; z < GROUND_TILE; z += step)
    for (let x = 0; x < GROUND_TILE; x += step) {
      const px = x0 + x + random() * step;
      const pz = z0 + z + random() * step;
      const r1 = random();
      const r2 = random();
      const r3 = random();
      const h = groundAt(field, px, pz);
      if (h < 3.2) continue;
      if (roadDistanceAt(field, px, pz) < 5) continue;
      const slope = slopeAt(field, px, pz);
      if (slope > 0.7) continue;
      const forest = biome.forest(px, pz);
      const meadow = (1 - forest * 0.75) * (1 - smoothstep(240, 330, h));
      if (r1 > meadow * 0.55) continue;
      const flowers = biome.flowers(px, pz);
      let model: string;
      if (forest > 0.5 && r2 < 0.25) model = r3 < 0.6 ? 'Fern_1' : 'Plant_1';
      else if (r2 < flowers * 0.35)
        model = r3 < 0.5 ? 'Flower_3_Group' : 'Flower_4_Group';
      else if (r2 < 0.06) model = 'Clover_1';
      else
        model =
          r3 < 0.5
            ? 'Grass_Common_Short'
            : r3 < 0.8
              ? 'Grass_Wispy_Short'
              : 'Grass_Common_Tall';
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
