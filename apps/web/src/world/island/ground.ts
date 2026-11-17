import { fbm, noise2d, smoothstep } from '../scene/random';
import type { BakedRelief } from './baked';
import { ROAD_HALF_WIDTH, type RoadSegment } from './roads';

/**
 * The ground the app stands on: the baked relief (20 m), interpolated
 * smoothly, with fine detail added where no road is, and a flat bed cut for
 * every road. Everything asks it how high the ground is: the terrain's
 * meshes, the trees, the cameras.
 */

/** The road bed: flat this far each side of the centreline, m */
const BED = ROAD_HALF_WIDTH + 1.6;
/** Then a bank back to the land, m */
const BANK = 9;
/** Ground just under the tarmac: no z-fighting */
const UNDER_ROAD = 0.12;
const BUCKET = 32;

/** Catmull-Rom weights: smooth slopes between the baked samples */
function cubic(p0: number, p1: number, p2: number, p3: number, t: number) {
  return (
    p1 +
    0.5 *
      t *
      (p2 -
        p0 +
        t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))
  );
}

interface Segment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  ay: number;
  by: number;
}

export class Ground {
  private readonly buckets = new Map<number, Segment[]>();
  private readonly detail: (x: number, y: number) => number;

  constructor(
    readonly relief: BakedRelief,
    readonly roads: RoadSegment[],
    seed: number,
  ) {
    this.detail = noise2d(seed + 40);
    for (const road of roads)
      for (let k = 0; k + 1 < road.xs.length; k += 1) {
        const segment = {
          ax: road.xs[k],
          az: road.zs[k],
          bx: road.xs[k + 1],
          bz: road.zs[k + 1],
          ay: road.ys[k],
          by: road.ys[k + 1],
        };
        const x0 = Math.floor(
          (Math.min(segment.ax, segment.bx) - BED - BANK) / BUCKET,
        );
        const x1 = Math.floor(
          (Math.max(segment.ax, segment.bx) + BED + BANK) / BUCKET,
        );
        const z0 = Math.floor(
          (Math.min(segment.az, segment.bz) - BED - BANK) / BUCKET,
        );
        const z1 = Math.floor(
          (Math.max(segment.az, segment.bz) + BED + BANK) / BUCKET,
        );
        for (let bz = z0; bz <= z1; bz += 1)
          for (let bx = x0; bx <= x1; bx += 1) {
            const key = bz * 100003 + bx;
            const list = this.buckets.get(key) ?? [];
            list.push(segment);
            this.buckets.set(key, list);
          }
      }
  }

  /** The baked relief alone, bicubic */
  macro(x: number, z: number): number {
    const { size, cell, origin, heights } = this.relief;
    const fx = Math.min(size - 2.001, Math.max(1, (x - origin) / cell));
    const fz = Math.min(size - 2.001, Math.max(1, (z - origin) / cell));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const row = (r: number) =>
      cubic(
        heights[r * size + i - 1],
        heights[r * size + i],
        heights[r * size + i + 1],
        heights[r * size + i + 2],
        u,
      );
    return cubic(row(j - 1), row(j), row(j + 1), row(j + 2), v);
  }

  /** The nearest road: its distance and its height there; null past the bank */
  nearestRoad(
    x: number,
    z: number,
  ): { distance: number; height: number } | null {
    const list = this.buckets.get(
      Math.floor(z / BUCKET) * 100003 + Math.floor(x / BUCKET),
    );
    if (!list) return null;
    let best = BED + BANK;
    let height = 0;
    for (const s of list) {
      const ex = s.bx - s.ax;
      const ez = s.bz - s.az;
      const t = Math.min(
        1,
        Math.max(
          0,
          ((x - s.ax) * ex + (z - s.az) * ez) / (ex * ex + ez * ez || 1),
        ),
      );
      const d = Math.hypot(x - s.ax - ex * t, z - s.az - ez * t);
      if (d < best) {
        best = d;
        height = s.ay + (s.by - s.ay) * t;
      }
    }
    return best < BED + BANK ? { distance: best, height } : null;
  }

  height(x: number, z: number): number {
    const base = this.macro(x, z);
    const road = this.nearestRoad(x, z);
    // Small undulations, a metre or two, faded out at the roads and the sea
    const quiet = road ? smoothstep(BED, BED + BANK, road.distance) : 1;
    const land = smoothstep(0.5, 6, base);
    const h = base + fbm(this.detail, x / 38, z / 38, 3) * 1.6 * quiet * land;
    if (!road) return h;
    const w = 1 - smoothstep(BED, BED + BANK, road.distance);
    return h + (road.height - UNDER_ROAD - h) * w;
  }

  /** m to the nearest road's centreline; BED + BANK and beyond means "far" */
  roadDistance(x: number, z: number): number {
    return this.nearestRoad(x, z)?.distance ?? BED + BANK;
  }

  /** Slope of the baked relief, rise over run */
  slope(x: number, z: number): number {
    const e = 6;
    const dx = this.macro(x + e, z) - this.macro(x - e, z);
    const dz = this.macro(x, z + e) - this.macro(x, z - e);
    return Math.hypot(dx, dz) / (2 * e);
  }
}
