import { fbm, noise2d, smoothstep } from '../scene/random';
import type { BakedRelief } from './baked';
import { ROAD_HALF_WIDTH, type RoadSegment } from './roads';
import {
  type Crossing,
  STREAM_BANK_MAX,
  STREAM_BANK_SLOPE,
  type Stream,
  streamBank,
} from './streams';

/**
 * The ground the app stands on: the baked relief (20 m), interpolated
 * smoothly, with fine detail added where no road is, a flat bed cut for
 * every road and a channel for every stream. Everything asks it how high the
 * ground is: the terrain's meshes, the trees, the cameras.
 */

/** The road bed: flat this far each side of the centreline, m */
const BED = ROAD_HALF_WIDTH + 1.6;
/** Then a bank back to the land, m */
const BANK = 9;
/** Ground just under the tarmac: no z-fighting */
const UNDER_ROAD = 0.12;
const BUCKET = 32;
/** How far past a paved surface's edge the ground stays under it, m */
const PAVED_REACH = 4.5;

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

interface StreamSegment extends Segment {
  /** Bed widths at each end */
  aw: number;
  bw: number;
}

/**
 * A level platform: a village square, a house's footprint. The ground is
 * flat at `y` over the rectangle and banks back to the land around it.
 */
/** How far past the water's edge a stream's bed runs flat, m (see Ground.shore) */
const STREAM_SHORE = 2.2;

interface PavedTriangle {
  a: { x: number; y: number; z: number };
  b: { x: number; y: number; z: number };
  c: { x: number; y: number; z: number };
}

export interface Pad {
  x: number;
  z: number;
  /** Unit vector along the rectangle's width */
  dx: number;
  dz: number;
  halfWidth: number;
  halfDepth: number;
  y: number;
  /** m over which the ground eases back to its own height */
  bank: number;
}

/**
 * Far from the camera the ground is drawn coarse, from the baked relief
 * alone. Between these distances, m, everything near the ground eases from
 * its fine height to the coarse one, so the switch shows nothing.
 */
export const MORPH = { start: 380, end: 580 };

/** How far into the morph a point at distance d is, 0 to 1 */
export const morphAt = (d: number) => smoothstep(MORPH.start, MORPH.end, d);

/** The same, for shaders: `islandMorph(worldXZ)` against the camera */
export const MORPH_GLSL = /* glsl */ `
float islandMorph(vec2 world) {
  return smoothstep(${MORPH.start.toFixed(1)}, ${MORPH.end.toFixed(1)}, distance(world, cameraPosition.xz));
}
`;

/** Streams reach this far from their centreline at most, m: the widest bed and its banks */
const STREAM_REACH = 4.5 + STREAM_BANK_MAX;

/** Adds a segment to every bucket its box, grown by `reach`, touches */
function bucketSegment<T extends Segment>(
  buckets: Map<number, T[]>,
  segment: T,
  reach: number,
) {
  const x0 = Math.floor((Math.min(segment.ax, segment.bx) - reach) / BUCKET);
  const x1 = Math.floor((Math.max(segment.ax, segment.bx) + reach) / BUCKET);
  const z0 = Math.floor((Math.min(segment.az, segment.bz) - reach) / BUCKET);
  const z1 = Math.floor((Math.max(segment.az, segment.bz) + reach) / BUCKET);
  for (let bz = z0; bz <= z1; bz += 1)
    for (let bx = x0; bx <= x1; bx += 1) {
      const key = bz * 100003 + bx;
      const list = buckets.get(key) ?? [];
      list.push(segment);
      buckets.set(key, list);
    }
}

/** The point of segment s nearest to (x, z): its distance and where along s, 0 to 1 */
function nearestOn(s: Segment, x: number, z: number) {
  const ex = s.bx - s.ax;
  const ez = s.bz - s.az;
  const t = Math.min(
    1,
    Math.max(0, ((x - s.ax) * ex + (z - s.az) * ez) / (ex * ex + ez * ez || 1)),
  );
  return { d: Math.hypot(x - s.ax - ex * t, z - s.az - ez * t), t };
}

export class Ground {
  private readonly buckets = new Map<number, Segment[]>();
  private readonly streamBuckets = new Map<number, StreamSegment[]>();
  private readonly padBuckets = new Map<number, Pad[]>();
  private readonly pavedBuckets = new Map<number, PavedTriangle[]>();
  private readonly detail: (x: number, y: number) => number;

  constructor(
    readonly relief: BakedRelief,
    readonly roads: RoadSegment[],
    seed: number,
    readonly streams: Stream[] = [],
    /** Where streams pass under roads: only bridges open the road's bed */
    readonly crossings: Crossing[] = [],
  ) {
    this.detail = noise2d(seed + 40);
    for (const road of roads)
      for (let k = 0; k + 1 < road.xs.length; k += 1)
        bucketSegment(
          this.buckets,
          {
            ax: road.xs[k],
            az: road.zs[k],
            bx: road.xs[k + 1],
            bz: road.zs[k + 1],
            ay: road.ys[k],
            by: road.ys[k + 1],
          },
          BED + BANK,
        );
    for (const stream of streams)
      for (let k = 0; k + 1 < stream.xs.length; k += 1)
        bucketSegment(
          this.streamBuckets,
          {
            ax: stream.xs[k],
            az: stream.zs[k],
            bx: stream.xs[k + 1],
            bz: stream.zs[k + 1],
            ay: stream.beds[k],
            by: stream.beds[k + 1],
            aw: stream.widths[k],
            bw: stream.widths[k + 1],
          },
          STREAM_REACH,
        );
  }

  /** Levels platforms into the ground: squares, house footprints */
  addPads(pads: Pad[]) {
    for (const pad of pads) {
      const reach = Math.hypot(pad.halfWidth, pad.halfDepth) + pad.bank;
      for (
        let bz = Math.floor((pad.z - reach) / BUCKET);
        bz <= Math.floor((pad.z + reach) / BUCKET);
        bz += 1
      )
        for (
          let bx = Math.floor((pad.x - reach) / BUCKET);
          bx <= Math.floor((pad.x + reach) / BUCKET);
          bx += 1
        ) {
          const key = bz * 100003 + bx;
          const list = this.padBuckets.get(key) ?? [];
          list.push(pad);
          this.padBuckets.set(key, list);
        }
    }
  }

  /**
   * Surfaces laid over the ground that it must stay under: the junctions,
   * whose tarmac follows each road's slope where a pad would be flat. Each
   * is a ring round a centre, filled as a fan. The ground stays under it
   * `PAVED_REACH` m past its edge too: the terrain's mesh is 4 m across,
   * and a vertex outside, higher, would tilt its triangle up through it
   */
  addPaved(
    surfaces: {
      centre: { x: number; y: number; z: number };
      ring: { x: number; y: number; z: number }[];
    }[],
  ) {
    for (const { centre, ring } of surfaces)
      ring.forEach((b, i) => {
        const c = ring[(i + 1) % ring.length];
        const triangle: PavedTriangle = { a: centre, b, c };
        const r = PAVED_REACH;
        const minX = Math.min(centre.x, b.x, c.x) - r;
        const maxX = Math.max(centre.x, b.x, c.x) + r;
        const minZ = Math.min(centre.z, b.z, c.z) - r;
        const maxZ = Math.max(centre.z, b.z, c.z) + r;
        for (
          let bz = Math.floor(minZ / BUCKET);
          bz <= Math.floor(maxZ / BUCKET);
          bz += 1
        )
          for (
            let bx = Math.floor(minX / BUCKET);
            bx <= Math.floor(maxX / BUCKET);
            bx += 1
          ) {
            const key = bz * 100003 + bx;
            const list = this.pavedBuckets.get(key) ?? [];
            list.push(triangle);
            this.pavedBuckets.set(key, list);
          }
      });
  }

  /**
   * The paved surface's height over a point, or at its nearest edge within
   * `reach` m; null away from it
   */
  pavedAt(x: number, z: number, reach = PAVED_REACH): number | null {
    const list = this.pavedBuckets.get(
      Math.floor(z / BUCKET) * 100003 + Math.floor(x / BUCKET),
    );
    if (!list) return null;
    let top: number | null = null;
    const keep = (y: number) => {
      // Overlapping triangles (a ring turning back on itself): the lowest
      if (top === null || y < top) top = y;
    };
    for (const { a, b, c } of list) {
      const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(d) < 1e-9) continue;
      const l1 = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d;
      const l2 = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d;
      const l3 = 1 - l1 - l2;
      if (l1 >= 0 && l2 >= 0 && l3 >= 0) {
        keep(l1 * a.y + l2 * b.y + l3 * c.y);
        continue;
      }
      // Outside: the nearest point of its edges, if near enough
      for (const [p, q] of [
        [a, b],
        [b, c],
        [c, a],
      ] as const) {
        const ex = q.x - p.x;
        const ez = q.z - p.z;
        const t = Math.max(
          0,
          Math.min(
            1,
            ((x - p.x) * ex + (z - p.z) * ez) / (ex * ex + ez * ez || 1),
          ),
        );
        if (Math.hypot(p.x + ex * t - x, p.z + ez * t - z) < reach)
          keep(p.y + (q.y - p.y) * t);
      }
    }
    return top;
  }

  /**
   * Whether a point is on a pad's rectangle (a square, a house's footprint)
   * or within `margin` m of it: paved or built, nothing grows there
   */
  onPad(x: number, z: number, margin = 0): boolean {
    const list = this.padBuckets.get(
      Math.floor(z / BUCKET) * 100003 + Math.floor(x / BUCKET),
    );
    if (!list) return false;
    return list.some((pad) => {
      const px = x - pad.x;
      const pz = z - pad.z;
      const u = Math.abs(px * pad.dx + pz * pad.dz);
      const v = Math.abs(-px * pad.dz + pz * pad.dx);
      return u < pad.halfWidth + margin && v < pad.halfDepth + margin;
    });
  }

  /** How much a pad holds this point, 0 to 1, and its level */
  private padAt(x: number, z: number): { weight: number; y: number } | null {
    const list = this.padBuckets.get(
      Math.floor(z / BUCKET) * 100003 + Math.floor(x / BUCKET),
    );
    if (!list) return null;
    let best: { weight: number; y: number } | null = null;
    for (const pad of list) {
      const px = x - pad.x;
      const pz = z - pad.z;
      // Distance outside the rectangle, 0 inside it
      const u = Math.abs(px * pad.dx + pz * pad.dz) - pad.halfWidth;
      const v = Math.abs(-px * pad.dz + pz * pad.dx) - pad.halfDepth;
      const outside = Math.hypot(Math.max(0, u), Math.max(0, v));
      const weight = 1 - smoothstep(0, pad.bank, outside);
      if (weight > 0 && (!best || weight > best.weight))
        best = { weight, y: pad.y };
    }
    return best;
  }

  /**
   * Whether a point is in a stream's channel or on the banks it cut, or
   * within `margin` m of them: no place to build or park, the ground
   * falling away into the valley
   */
  inStreamValley(x: number, z: number, margin = 0): boolean {
    const stream = this.nearestStream(x, z);
    if (!stream) return false;
    const depth = Math.max(0, this.macro(x, z) - stream.bed);
    const banks = Math.min(
      STREAM_BANK_MAX,
      Math.max(streamBank(stream.width), depth * STREAM_BANK_SLOPE),
    );
    return stream.distance < stream.width / 2 + STREAM_SHORE + banks + margin;
  }

  /** The ground's normal as the coarse relief has it */
  coarseNormal(x: number, z: number): [number, number, number] {
    const e = 10;
    const nx = this.macro(x - e, z) - this.macro(x + e, z);
    const nz = this.macro(x, z - e) - this.macro(x, z + e);
    const ny = 2 * e;
    const l = Math.hypot(nx, ny, nz);
    return [nx / l, ny / l, nz / l];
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
      const { d, t } = nearestOn(s, x, z);
      if (d < best) {
        best = d;
        height = s.ay + (s.by - s.ay) * t;
      }
    }
    return best < BED + BANK ? { distance: best, height } : null;
  }

  /** The nearest stream: how far, its bed's height and width there; null when none is near */
  nearestStream(
    x: number,
    z: number,
  ): { distance: number; bed: number; width: number } | null {
    const list = this.streamBuckets.get(
      Math.floor(z / BUCKET) * 100003 + Math.floor(x / BUCKET),
    );
    if (!list) return null;
    let best: { distance: number; bed: number; width: number } | null = null;
    for (const s of list) {
      const { d, t } = nearestOn(s, x, z);
      if (d >= STREAM_REACH || (best && d >= best.distance)) continue;
      best = {
        distance: d,
        bed: s.ay + (s.by - s.ay) * t,
        width: s.aw + (s.bw - s.aw) * t,
      };
    }
    return best;
  }

  /** Under a bridge: the stream's channel goes on under the road */
  private underBridge(x: number, z: number) {
    for (const c of this.crossings) {
      if (c.kind !== 'bridge') continue;
      const px = x - c.x;
      const pz = z - c.z;
      if (
        Math.abs(px * c.dx + pz * c.dz) < c.span / 2 - 1 &&
        Math.abs(-px * c.dz + pz * c.dx) < BED + BANK + 2
      )
        return true;
    }
    return false;
  }

  height(x: number, z: number): number {
    return this.probe(x, z).height;
  }

  /**
   * Everything about a point at once: its height, how far the nearest road
   * is, the nearest stream. For callers that need all three, one search
   * instead of three.
   */
  probe(
    x: number,
    z: number,
  ): {
    height: number;
    road: number;
    stream: { distance: number; bed: number; width: number } | null;
  } {
    const road = this.nearestRoad(x, z);
    const stream = this.nearestStream(x, z);
    return {
      height: this.shape(x, z, road, stream),
      road: road?.distance ?? BED + BANK,
      stream,
    };
  }

  private shape(
    x: number,
    z: number,
    road: { distance: number; height: number } | null,
    stream: { distance: number; bed: number; width: number } | null,
  ): number {
    const base = this.macro(x, z);
    const bank = stream ? streamBank(stream.width) : 0;
    // Small undulations, a metre or two, faded out at the roads, the
    // streams and the sea
    const quiet =
      (road ? smoothstep(BED, BED + BANK, road.distance) : 1) *
      (stream
        ? smoothstep(
            stream.width / 2,
            stream.width / 2 + bank + 8,
            stream.distance,
          )
        : 1);
    const land = smoothstep(0.5, 6, base);
    let h = base + fbm(this.detail, x / 38, z / 38, 3) * 1.6 * quiet * land;
    const pad = this.padAt(x, z);
    if (pad) h += (pad.y - h) * pad.weight;
    if (road) {
      const w = 1 - smoothstep(BED, BED + BANK, road.distance);
      h += (road.height - UNDER_ROAD - h) * w;
    }
    const paved = this.pavedAt(x, z);
    if (paved !== null) h = Math.min(h, paved - UNDER_ROAD);
    if (!stream || stream.bed >= h) return h;
    // The channel: a flat bed, banks rising back to the land; the deeper
    // the cut, the wider the banks, so a gorge is a small valley, not a trench
    const banks = Math.min(
      STREAM_BANK_MAX,
      Math.max(bank, (h - stream.bed) * STREAM_BANK_SLOPE),
    );
    // The bed runs flat a little past the water's edge: the ground's
    // triangles stay under the water, whose own smooth edge then shows,
    // not the jagged line where it would cut through them
    const flat = stream.width / 2 + STREAM_SHORE;
    let carve = 1 - smoothstep(flat, flat + banks, stream.distance);
    // The road's bed stays whole but over a bridge: elsewhere a culvert
    // takes the water under it
    if (road && !this.underBridge(x, z))
      carve *= smoothstep(BED + 0.5, BED + 4, road.distance);
    return h + (stream.bed - h) * carve;
  }

  /**
   * The shore nearest a point, and the way out to sea from it: where a
   * clifftop town keeps its harbour, where its beach is
   */
  nearestShore(
    x: number,
    z: number,
  ): { x: number; z: number; dx: number; dz: number } | null {
    let shore: { x: number; z: number; dx: number; dz: number } | null = null;
    let nearest = Infinity;
    for (let a = 0; a < 48; a += 1) {
      const dx = Math.cos((a / 48) * Math.PI * 2);
      const dz = Math.sin((a / 48) * Math.PI * 2);
      for (let r = 20; r < 900 && r < nearest; r += 8)
        if (this.macro(x + dx * r, z + dz * r) < 0.5) {
          nearest = r;
          shore = { x: x + dx * r, z: z + dz * r, dx, dz };
          break;
        }
    }
    return shore;
  }

  /** How far past the water's edge a stream's bed runs flat, m */
  static readonly shore = STREAM_SHORE;

  /** Height of a stream's water at a point of it, m */
  static waterLevel(bed: number, width: number) {
    return bed + 0.3 + width * 0.03;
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
