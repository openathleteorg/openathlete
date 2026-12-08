import { fbm, noise2d, smoothstep } from '../scene/random';
import { COAST, COVES, HILLS, LAKE, type Point, RIDGES } from './plan';
import { centripetal } from './spline';

/**
 * The island's natural relief, before any road is cut into it, from the
 * plan: a coastline, mountain ridges with their cols, a lake. Seeded noise
 * roughens it so nothing looks drawn.
 */

/** Half the side of the square the world fits in, m */
export const ISLAND_HALF_SIZE = 6400;
/** Sea level, m: below is water */
export const SEA_LEVEL = 0;
const SEA_FLOOR = -45;

export interface Relief {
  seed: number;
  /** Ground height at a point, m */
  height: (x: number, z: number) => number;
  /** m inland from the coast; negative at sea */
  inland: (x: number, z: number) => number;
}

/** The coast as a dense closed polyline, through its control points */
function coastline(): Point[] {
  const n = COAST.length;
  const dense: Point[] = [];
  for (let i = 0; i < n; i += 1)
    for (let s = 0; s < 12; s += 1)
      dense.push(
        centripetal(
          COAST[(i - 1 + n) % n],
          COAST[i],
          COAST[(i + 1) % n],
          COAST[(i + 2) % n],
          s / 12,
        ),
      );
  return dense;
}

/** Segments in a coarse grid, for fast nearest-segment queries */
class SegmentGrid {
  private readonly cells = new Map<string, number[]>();
  constructor(
    private readonly points: Point[],
    private readonly cell: number,
  ) {
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const x0 = Math.floor(Math.min(a[0], b[0]) / cell);
      const x1 = Math.floor(Math.max(a[0], b[0]) / cell);
      const z0 = Math.floor(Math.min(a[1], b[1]) / cell);
      const z1 = Math.floor(Math.max(a[1], b[1]) / cell);
      for (let x = x0; x <= x1; x += 1)
        for (let z = z0; z <= z1; z += 1) {
          const key = `${x},${z}`;
          const list = this.cells.get(key) ?? [];
          list.push(i);
          this.cells.set(key, list);
        }
    }
  }

  /** Distance to the nearest segment, searching out to `reach` m */
  distance(x: number, z: number, reach: number): number {
    let best = reach;
    const r = Math.ceil(reach / this.cell);
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    for (let dz = -r; dz <= r; dz += 1)
      for (let dx = -r; dx <= r; dx += 1) {
        const list = this.cells.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (const i of list) {
          const a = this.points[i];
          const b = this.points[(i + 1) % this.points.length];
          const ex = b[0] - a[0];
          const ez = b[1] - a[1];
          const t = Math.min(
            1,
            Math.max(
              0,
              ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1),
            ),
          );
          best = Math.min(
            best,
            Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t),
          );
        }
      }
    return best;
  }
}

/** Is the point inside the polygon? (even-odd rule) */
function inside(points: Point[], x: number, z: number): boolean {
  let result = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, zi] = points[i];
    const [xj, zj] = points[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)
      result = !result;
  }
  return result;
}

export function createRelief(seed: number): Relief {
  const warpNoise = noise2d(seed + 1);
  const shapeNoise = noise2d(seed + 2);
  const ridgeNoise = noise2d(seed + 3);
  const detailNoise = noise2d(seed + 4);
  const rollNoise = noise2d(seed + 5);
  const coast = coastline();
  const coastGrid = new SegmentGrid(coast, 400);

  /** m inland (negative at sea), the coast wobbled into capes and coves */
  const inland = (x: number, z: number) => {
    const wx = x + fbm(warpNoise, x / 900, z / 900, 3) * 260;
    const wz = z + fbm(warpNoise, x / 900 + 31, z / 900, 3) * 260;
    const d = coastGrid.distance(wx, wz, 2400);
    let signed = inside(coast, wx, wz) ? d : -d;
    // The coves' bays: the coast drawn in, a rounded inlet
    for (const cove of COVES) {
      const r = Math.hypot(x - cove.at[0], z - cove.at[1]);
      signed -= cove.bay * (1 - smoothstep(cove.bay * 0.6, cove.bay * 2.4, r));
    }
    return signed;
  };

  /** The ridges' height here, merged with a smooth maximum */
  const mountains = (x: number, z: number) => {
    let sum = 0;
    for (const ridge of RIDGES) {
      // Nearest point of the crest, and the crest's height there
      let best = Infinity;
      let crest = 0;
      let north = false;
      for (let i = 0; i + 1 < ridge.crest.length; i += 1) {
        const a = ridge.crest[i];
        const b = ridge.crest[i + 1];
        const ex = b.at[0] - a.at[0];
        const ez = b.at[1] - a.at[1];
        const t = Math.min(
          1,
          Math.max(
            0,
            ((x - a.at[0]) * ex + (z - a.at[1]) * ez) / (ex * ex + ez * ez),
          ),
        );
        const d = Math.hypot(x - a.at[0] - ex * t, z - a.at[1] - ez * t);
        if (d < best) {
          best = d;
          // Which side of the crest: the cross product with its direction
          north = ex * (z - a.at[1]) - ez * (x - a.at[0]) < 0;
          // Smooth between crest points: summits round, cols saddle-shaped
          const s = t * t * (3 - 2 * t);
          crest = a.height + (b.height - a.height) * s;
        }
      }
      // Spurs and gullies: the slope's width wanders
      const side = north ? (ridge.widthNorth ?? ridge.width) : ridge.width;
      const width =
        side * (0.8 + 0.4 * (fbm(shapeNoise, x / 700, z / 700, 3) + 0.5));
      const t = Math.min(1, best / width);
      // Rounded at the crest, steepest halfway down, easing into the plain
      const u = 1 - t;
      const profile = u * u * (3 - 2 * u);
      const ridged = 1 - Math.abs(fbm(ridgeNoise, x / 520, z / 520, 4));
      const h = crest * profile * (0.88 + 0.2 * ridged * ridged);
      sum += Math.exp(h / 60);
    }
    return (
      60 * Math.log(sum / RIDGES.length + 1e-9) + 60 * Math.log(RIDGES.length)
    );
  };

  const height = (x: number, z: number) => {
    const d = inland(x, z);
    if (d < -900) return SEA_FLOOR;
    // From the shore: beach, then the plain rising inland
    const plain =
      smoothstep(0, 900, d) * 28 +
      fbm(shapeNoise, x / 1100, z / 1100, 4) * 18 * smoothstep(100, 900, d);
    // The lowlands roll: long swells of a kilometre and more, and lesser
    // ones on them, rising inland. No plain is ever flat
    const rolling =
      (fbm(rollNoise, x / 1300, z / 1300, 3) * 0.7 +
        fbm(rollNoise, x / 420 + 17, z / 420, 3) * 0.3 +
        0.35) *
      48 *
      smoothstep(150, 1400, d);
    // The single hills, rounded at the top, their flanks wavering
    let hills = 0;
    for (const hill of HILLS) {
      const r =
        Math.hypot(x - hill.at[0], z - hill.at[1]) /
        (hill.radius *
          (0.85 + 0.3 * (fbm(shapeNoise, x / 400, z / 400, 2) + 0.5)));
      if (r < 1) {
        const u = 1 - r;
        hills = Math.max(hills, hill.height * u * u * (3 - 2 * u));
      }
    }
    let h = Math.max(plain, mountains(x, z));
    // Both on top of the land, the swells fading up the mountains' flanks,
    // which have their own spurs and gullies
    h += (Math.max(0, rolling) + hills) * (1 - smoothstep(110, 320, h));
    // Cliffs where the mountains meet the sea: the land stays high to the edge
    const cliff = smoothstep(80, 900, h) * (1 - smoothstep(20, 140, d));
    h *= 1 - (1 - smoothstep(-10, 120, d)) * (1 - cliff * 0.85);
    h += fbm(detailNoise, x / 110, z / 110, 3) * 3 * smoothstep(0, 200, d);
    // Round a cove the land comes down to the water, gently: a small
    // valley a road can wind down into, the port at its head
    for (const cove of COVES) {
      const r = Math.hypot(x - cove.at[0], z - cove.at[1]);
      if (r > cove.radius) continue;
      const low = 1.2 + Math.max(0, r - cove.bay) * 0.06;
      const w = 1 - smoothstep(cove.radius * 0.45, cove.radius, r);
      h = Math.min(h, h + (low - h) * w);
    }
    // The lake's basin
    const lake = Math.hypot(x - LAKE.at[0], z - LAKE.at[1]) / LAKE.radius;
    if (lake < 1.6)
      h =
        h +
        (LAKE.level - 9 - h) *
          (1 -
            smoothstep(
              0.7,
              1.6,
              lake + fbm(shapeNoise, x / 300, z / 300, 2) * 0.3,
            ));
    // Into the sea: under water past the beach, down to the floor
    if (d < 0) return Math.max(SEA_FLOOR, Math.min(h, d * 0.12 - 0.5));
    return h;
  };

  return { seed, height, inland };
}
