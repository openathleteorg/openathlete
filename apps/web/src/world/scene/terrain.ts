import { elevationAt } from '../route/route';
import { fbm, noise2d, smoothstep } from './random';
import type { RoutePath } from './route-path';

/**
 * The ground around a route: a height field whose hills grow with the
 * distance from the road, and that meets the road's own elevation along
 * it, so the road always sits on the ground.
 */
export interface Terrain {
  /** Metres per side, centred on the origin */
  size: number;
  /** Cells per side; heights has (cells + 1)² values */
  cells: number;
  heights: Float32Array;
  /** Distance to the road centre for each vertex, m */
  roadDistance: Float32Array;
  waterLevel: number;
  minHeight: number;
  maxHeight: number;
}

export const ROAD_HALF_WIDTH = 3.5;
/**
 * The ground is just under the road up to here from its centre, m: wider
 * than a facet's diagonal (16 m cells), so no facet under the road has a
 * corner on the hillside
 */
const FLAT_UNTIL = ROAD_HALF_WIDTH + 13;
/** ...and free from here on */
const FREE_FROM = 75;
/** Bucket size of the road lookup, m */
const BUCKET = 40;
/** Farther than this from the road, the exact distance does not matter */
const SEARCH = 160;

/** Nearest road sample: a grid of buckets of road points */
export class RoadIndex {
  private readonly buckets = new Map<string, number[]>();

  constructor(private readonly path: RoutePath) {
    for (let i = 0; i < path.xs.length; i += 1) {
      const key = this.key(path.xs[i], path.zs[i]);
      const bucket = this.buckets.get(key);
      if (bucket) bucket.push(i);
      else this.buckets.set(key, [i]);
    }
  }

  private key(x: number, z: number) {
    return `${Math.floor(x / BUCKET)},${Math.floor(z / BUCKET)}`;
  }

  /** Distance to the road and the road's elevation there, within SEARCH */
  nearest(x: number, z: number): { distance: number; elevation: number } {
    const bx = Math.floor(x / BUCKET);
    const bz = Math.floor(z / BUCKET);
    const reach = Math.ceil(SEARCH / BUCKET);
    let best = Infinity;
    let bestIndex = -1;
    for (let i = -reach; i <= reach; i += 1)
      for (let j = -reach; j <= reach; j += 1) {
        const bucket = this.buckets.get(`${bx + i},${bz + j}`);
        if (!bucket) continue;
        for (const k of bucket) {
          const d = (this.path.xs[k] - x) ** 2 + (this.path.zs[k] - z) ** 2;
          if (d < best) {
            best = d;
            bestIndex = k;
          }
        }
      }
    if (bestIndex < 0) return { distance: Infinity, elevation: NaN };
    return {
      distance: Math.sqrt(best),
      elevation: elevationAt(this.path.route, this.path.distances[bestIndex]),
    };
  }
}

export function buildTerrain(
  path: RoutePath,
  index: RoadIndex,
  seed: number,
): Terrain {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let roadMin = Infinity;
  let roadSum = 0;
  for (let i = 0; i < path.xs.length; i += 1) {
    minX = Math.min(minX, path.xs[i]);
    maxX = Math.max(maxX, path.xs[i]);
    minZ = Math.min(minZ, path.zs[i]);
    maxZ = Math.max(maxZ, path.zs[i]);
    const e = elevationAt(path.route, path.distances[i]);
    roadMin = Math.min(roadMin, e);
    roadSum += e;
  }
  const roadMean = roadSum / path.xs.length;
  // Room around the loop for hills, then mountains at the edge
  const extent = Math.max(maxX - minX, maxZ - minZ);
  const size = Math.ceil((extent + 1600) / 100) * 100;
  // 16 m facets: low-poly, and a light mesh (the road has its own)
  const cells = Math.min(256, Math.round(size / 16));
  const hills = noise2d(seed);
  const ridges = noise2d(seed + 1);
  const heights = new Float32Array((cells + 1) ** 2);
  const roadDistance = new Float32Array((cells + 1) ** 2);
  const half = size / 2;
  const cell = size / cells;
  let minHeight = Infinity;
  let maxHeight = -Infinity;
  for (let iz = 0; iz <= cells; iz += 1)
    for (let ix = 0; ix <= cells; ix += 1) {
      const x = -half + ix * cell;
      const z = -half + iz * cell;
      const near = index.nearest(x, z);
      // Hills grow away from the road; mountains rise near the map's edge
      const away = smoothstep(20, 500, near.distance);
      const edge = smoothstep(
        half * 0.55,
        half,
        Math.max(Math.abs(x), Math.abs(z)),
      );
      const natural =
        roadMean +
        fbm(hills, x / 700, z / 700, 5) * (12 + 55 * away) +
        Math.abs(fbm(ridges, x / 450, z / 450, 3)) * 260 * edge +
        edge * 60;
      const road = Number.isFinite(near.elevation) ? near.elevation : natural;
      // Under the road by a little: a facet spanning the verge must not
      // poke through the asphalt
      const h =
        road -
        0.35 +
        (natural - road + 0.35) *
          smoothstep(FLAT_UNTIL, FREE_FROM, near.distance);
      const k = iz * (cells + 1) + ix;
      heights[k] = h;
      roadDistance[k] = near.distance;
      minHeight = Math.min(minHeight, h);
      maxHeight = Math.max(maxHeight, h);
    }
  return {
    size,
    cells,
    heights,
    roadDistance,
    // Lakes in the lows, always below the lowest point of the road
    waterLevel: roadMin - 5,
    minHeight,
    maxHeight,
  };
}

/** Ground height anywhere, by bilinear interpolation of the field */
export function heightAt(terrain: Terrain, x: number, z: number): number {
  const half = terrain.size / 2;
  const cell = terrain.size / terrain.cells;
  const fx = Math.min(terrain.cells - 1e-6, Math.max(0, (x + half) / cell));
  const fz = Math.min(terrain.cells - 1e-6, Math.max(0, (z + half) / cell));
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const row = terrain.cells + 1;
  const h = terrain.heights;
  const a = h[iz * row + ix];
  const b = h[iz * row + ix + 1];
  const c = h[(iz + 1) * row + ix];
  const d = h[(iz + 1) * row + ix + 1];
  return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
}
