import { fbm, noise2d, smoothstep } from '../scene/random';

/**
 * The island's natural relief, before any road is cut into it: a height in
 * metres for every point, from a few shapes placed by hand (a peak, hills, a
 * coastal plain) roughened by seeded noise. Hand-placed so the roads can be
 * designed against it; noise so it never looks drawn.
 *
 * Axes: x east, z south, metres from the island's centre; y up.
 */

/**
 * The island is drawn on a plan, then scaled: shapes and roads are placed in
 * plan metres, the world is this much larger. Grades soften as it grows.
 */
export const PLAN_SCALE = 1.5;
/** Half the side of the square the world fits in, m */
export const ISLAND_HALF_SIZE = 2400 * PLAN_SCALE;
/** Sea level, m: below is water */
export const SEA_LEVEL = 0;
/** The sea floor far from the coast, m */
const SEA_FLOOR = -38;

interface Bump {
  x: number;
  z: number;
  /** m above the plain */
  height: number;
  /** m: the bump's radius at about a third of its height */
  radius: number;
  /** 0 for a round hill, 1 for a rocky, ridged peak */
  rugged: number;
}

/** The shapes the island is made of */
const BUMPS: Bump[] = [
  // Le Pic: the island's summit, north of centre, and its shoulders
  { x: -200, z: -620, height: 280, radius: 430, rugged: 1 },
  { x: 260, z: -760, height: 150, radius: 330, rugged: 0.7 },
  { x: -720, z: -420, height: 120, radius: 360, rugged: 0.6 },
  // The eastern hills
  { x: 1180, z: 120, height: 110, radius: 330, rugged: 0.3 },
  { x: 1350, z: 560, height: 70, radius: 260, rugged: 0.2 },
  { x: 560, z: 180, height: 45, radius: 260, rugged: 0.1 },
  // The western downs, and the peninsula's spine
  { x: -1000, z: 180, height: 65, radius: 380, rugged: 0.1 },
  { x: -1450, z: 820, height: 40, radius: 300, rugged: 0 },
];

/** The island's outline: ellipses blended into one coast */
const LOBES = [
  // The main body
  { x: 0, z: -150, rx: 1550, rz: 1080, angle: 0 },
  // The south-west peninsula, the beaches
  { x: -1250, z: 760, rx: 720, rz: 360, angle: -0.5 },
  // The eastern headland
  { x: 1250, z: 380, rx: 620, rz: 640, angle: 0.3 },
  // The south coast, where the harbour is
  { x: 150, z: 600, rx: 900, rz: 520, angle: 0 },
];

export interface Relief {
  seed: number;
  /** Ground height at a point, m */
  height: (x: number, z: number) => number;
  /** 0 in the sea, 1 inland: the coast's soft edge */
  land: (x: number, z: number) => number;
}

export function createRelief(seed: number): Relief {
  const coastNoise = noise2d(seed + 1);
  const shapeNoise = noise2d(seed + 2);
  const ridgeNoise = noise2d(seed + 3);
  const detailNoise = noise2d(seed + 4);

  /** Distance to the coast as a fraction: under 1 is land */
  const coast = (x: number, z: number) => {
    // A smooth minimum of the lobes, so they merge without seams
    let sum = 0;
    for (const lobe of LOBES) {
      const c = Math.cos(lobe.angle);
      const s = Math.sin(lobe.angle);
      const dx = x - lobe.x;
      const dz = z - lobe.z;
      const u = (dx * c + dz * s) / lobe.rx;
      const v = (-dx * s + dz * c) / lobe.rz;
      sum += Math.exp(-8 * Math.hypot(u, v));
    }
    const d = -Math.log(sum) / 8 - 1;
    // Capes and coves along the outline
    return (
      d +
      0.12 * fbm(coastNoise, x / 520, z / 520, 3) +
      0.03 * fbm(coastNoise, x / 140 + 9, z / 140, 2)
    );
  };

  const land = (x: number, z: number) =>
    1 - smoothstep(-0.02, 0.06, coast(x, z));

  const height = (wx: number, wz: number) => {
    // The plan's shapes, at the world's scale
    const x = wx / PLAN_SCALE;
    const z = wz / PLAN_SCALE;
    const shore = land(x, z);
    // The coastal plain rises gently inland
    const inland = smoothstep(0.02, -0.4, coast(x, z));
    let h =
      2 + inland * 16 + fbm(shapeNoise, x / 700, z / 700, 4) * 14 * inland;
    for (const bump of BUMPS) {
      const r = Math.hypot(x - bump.x, z - bump.z) / bump.radius;
      if (r > 3) continue;
      const round = Math.exp(-r * r);
      // Ridged noise: sharp crests and gullies on the rugged ones
      const ridge =
        1 - Math.abs(fbm(ridgeNoise, x / 380 + bump.x, z / 380 + bump.z, 4));
      const shape =
        round * (1 - bump.rugged * 0.3 + bump.rugged * 0.38 * ridge * ridge);
      h += bump.height * shape;
    }
    h += fbm(detailNoise, wx / 90, wz / 90, 3) * 2.5 * inland;
    // Into the sea: the land drops past the beach to the floor
    return (
      SEA_FLOOR + (h - SEA_FLOOR) * shore + (shore < 1 ? -6 * (1 - shore) : 0)
    );
  };

  return {
    seed,
    height,
    land: (wx, wz) => land(wx / PLAN_SCALE, wz / PLAN_SCALE),
  };
}
