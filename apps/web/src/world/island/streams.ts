import { LAKE } from './plan';

/**
 * The island's streams, found the way water finds them: the baked relief is
 * filled so every hollow drains (priority flood), each cell sends its water
 * to the neighbour it was reached from, and the cells that gather enough of
 * it are channels. Traced once at bake time, from the cols to the sea.
 */

export interface BakedStream {
  /** x, z, bed height and bed width per point, interleaved */
  points: number[];
}

export interface Stream {
  xs: Float32Array;
  zs: Float32Array;
  /** Height of the stream's bed, m: never rising downstream */
  beds: Float32Array;
  /** Width of the bed, m */
  widths: Float32Array;
  /** m from the source */
  distances: Float32Array;
}

/**
 * A cell drains this much ground into a channel before it is one: 0.6 km²
 * in the lowlands, a third of it on the mountains' steep flanks, where
 * water gathers into gullies sooner.
 */
const CHANNEL_CELLS = 1500;
const MOUNTAIN_CHANNEL_CELLS = 500;
/** A stream must drop this much to be worth drawing, m */
const MIN_DROP = 3;
/** Shorter tributaries are left out, m */
const MIN_LENGTH = 450;
/** m between two points of a traced stream */
const SPACING = 6;

/** A binary min-heap of cell indices keyed by height */
class CellHeap {
  private readonly cells: Int32Array;
  private readonly keys: Float32Array;
  size = 0;

  constructor(capacity: number) {
    this.cells = new Int32Array(capacity);
    this.keys = new Float32Array(capacity);
  }

  push(cell: number, key: number) {
    let i = this.size;
    this.size += 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.keys[parent] <= key) break;
      this.cells[i] = this.cells[parent];
      this.keys[i] = this.keys[parent];
      i = parent;
    }
    this.cells[i] = cell;
    this.keys[i] = key;
  }

  pop(): number {
    const top = this.cells[0];
    this.size -= 1;
    const cell = this.cells[this.size];
    const key = this.keys[this.size];
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= this.size) break;
      if (child + 1 < this.size && this.keys[child + 1] < this.keys[child])
        child += 1;
      if (this.keys[child] >= key) break;
      this.cells[i] = this.cells[child];
      this.keys[i] = this.keys[child];
      i = child;
    }
    this.cells[i] = cell;
    this.keys[i] = key;
    return top;
  }
}

const NEIGHBOURS = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
] as const;

/** Chaikin's corner cutting: the grid's staircase becomes a meander */
function chaikin(points: [number, number][], rounds: number) {
  let line = points;
  for (let r = 0; r < rounds; r += 1) {
    const next: [number, number][] = [line[0]];
    for (let i = 0; i + 1 < line.length; i += 1) {
      const [ax, az] = line[i];
      const [bx, bz] = line[i + 1];
      next.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25]);
      next.push([ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    next.push(line[line.length - 1]);
    line = next;
  }
  return line;
}

/** A polyline resampled every `step` metres, its ends kept */
function resample(line: [number, number][], step: number) {
  const out: [number, number][] = [line[0]];
  let carry = step;
  for (let i = 0; i + 1 < line.length; i += 1) {
    const [ax, az] = line[i];
    const [bx, bz] = line[i + 1];
    const length = Math.hypot(bx - ax, bz - az);
    let s = carry;
    for (; s < length; s += step)
      out.push([ax + ((bx - ax) * s) / length, az + ((bz - az) * s) / length]);
    carry = s - length;
  }
  out.push(line[line.length - 1]);
  return out;
}

/**
 * Gaussian smoothing over `radius` points each side: the grid's eight
 * directions melt into curves. The ends stay where they are.
 */
function soften(line: [number, number][], radius: number) {
  const weights = Array.from({ length: radius * 2 + 1 }, (_, i) =>
    Math.exp(-(((i - radius) / (radius / 2)) ** 2) / 2),
  );
  let current = line;
  for (let round = 0; round < 2; round += 1)
    current = current.map((p, k) => {
      if (k === 0 || k === current.length - 1) return p;
      let x = 0;
      let z = 0;
      let total = 0;
      for (let o = -radius; o <= radius; o += 1) {
        const q = current[Math.min(current.length - 1, Math.max(0, k + o))];
        const w = weights[o + radius];
        x += q[0] * w;
        z += q[1] * w;
        total += w;
      }
      return [x / total, z / total] as [number, number];
    });
  return current;
}

/** Gentle meanders, a few metres either way, faded in and out at the ends */
function meander(line: [number, number][], seed: number) {
  const n = line.length;
  return line.map((p, k) => {
    const a = line[Math.max(0, k - 1)];
    const b = line[Math.min(n - 1, k + 1)];
    const tx = b[0] - a[0];
    const tz = b[1] - a[1];
    const length = Math.hypot(tx, tz) || 1;
    const s = k * 4;
    const swing =
      Math.sin(s / 23 + seed * 0.37) * 2.2 + Math.sin(s / 9.5 + seed) * 0.8;
    const fade = Math.min(1, k / 10, (n - 1 - k) / 10);
    return [
      p[0] - (tz / length) * swing * fade,
      p[1] + (tx / length) * swing * fade,
    ] as [number, number];
  });
}

/** A road as the streams see it: its centreline */
export interface RoadLine {
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
}

/**
 * The streams of a relief: heights on a size × size grid of `cell` metres
 * from `origin`. Returns each stream from its source down to the sea, the
 * lake, or the larger stream it joins, kept off the roads but where it
 * crosses them.
 */
export function traceStreams(
  heights: Float32Array,
  size: number,
  cell: number,
  origin: number,
  roads: RoadLine[] = [],
): BakedStream[] {
  // Water is steered off the roads: they count as higher ground for it
  const avoid = roadAvoidance(roads, size, cell, origin);
  const near = new RoadIndex(roads);
  const count = size * size;
  const receiver = new Int32Array(count).fill(-1);
  const order = new Int32Array(count);
  const visited = new Uint8Array(count);
  const heap = new CellHeap(count);
  const inLake = (i: number, j: number) =>
    Math.hypot(origin + i * cell - LAKE.at[0], origin + j * cell - LAKE.at[1]) <
      LAKE.radius * 1.7 && heights[j * size + i] < LAKE.level + 0.5;

  // The sea drains everything: start the flood from every cell under it
  for (let k = 0; k < count; k += 1)
    if (heights[k] <= 0) {
      visited[k] = 1;
      heap.push(k, heights[k]);
    }
  const routed = heights.map((h, k) => h + avoid[k]);
  const filled = Float32Array.from(routed);
  let popped = 0;
  while (heap.size > 0) {
    const c = heap.pop();
    order[popped] = c;
    popped += 1;
    const ci = c % size;
    const cj = (c - ci) / size;
    for (const [di, dj] of NEIGHBOURS) {
      const i = ci + di;
      const j = cj + dj;
      if (i < 0 || j < 0 || i >= size || j >= size) continue;
      const n = j * size + i;
      if (visited[n]) continue;
      visited[n] = 1;
      // A hollow fills up to its spill point, a hair higher each cell on
      filled[n] = Math.max(routed[n], filled[c] + 1e-3);
      receiver[n] = c;
      heap.push(n, filled[n]);
    }
  }

  // Water gathered: every cell passes its own and what it received downhill
  const area = new Float32Array(count).fill(1);
  for (let p = popped - 1; p >= 0; p -= 1) {
    const c = order[p];
    if (receiver[c] >= 0) area[receiver[c]] += area[c];
  }

  const lake = new Uint8Array(count);
  for (let j = 0; j < size; j += 1)
    for (let i = 0; i < size; i += 1) if (inLake(i, j)) lake[j * size + i] = 1;
  const steep = (k: number) => {
    const i = k % size;
    const j = (k - i) / size;
    if (i < 1 || j < 1 || i >= size - 1 || j >= size - 1) return 0;
    return (
      Math.hypot(
        heights[k + 1] - heights[k - 1],
        heights[k + size] - heights[k - size],
      ) /
      (2 * cell)
    );
  };
  const threshold = new Float32Array(count);
  for (let k = 0; k < count; k += 1)
    threshold[k] =
      CHANNEL_CELLS +
      (MOUNTAIN_CHANNEL_CELLS - CHANNEL_CELLS) *
        Math.min(1, Math.max(0, (steep(k) - 0.08) / 0.2));
  const channel = (k: number) =>
    area[k] >= threshold[k] && heights[k] > 0 && !lake[k];
  // Sources: channel cells no other channel cell drains into
  const fed = new Uint8Array(count);
  for (let k = 0; k < count; k += 1)
    if (channel(k) && receiver[k] >= 0) fed[receiver[k]] = 1;
  const heads: number[] = [];
  for (let k = 0; k < count; k += 1) if (channel(k) && !fed[k]) heads.push(k);
  // Longest first, so a main stream is traced whole and tributaries join it
  const lengthToMouth = (k: number) => {
    let n = 0;
    for (let c = k; c >= 0 && channel(c); c = receiver[c]) n += 1;
    return n;
  };
  heads.sort((a, b) => lengthToMouth(b) - lengthToMouth(a));

  const claimed = new Uint8Array(count);
  const streams: BakedStream[] = [];
  const at = (k: number): [number, number] => [
    origin + (k % size) * cell,
    origin + Math.floor(k / size) * cell,
  ];
  for (const head of heads) {
    const cells: number[] = [];
    let c = head;
    for (; c >= 0; c = receiver[c]) {
      cells.push(c);
      // Into the sea or the lake, or onto a stream already traced
      if (claimed[c] || heights[c] <= 0 || lake[c]) break;
      claimed[c] = 1;
    }
    if (cells.length * cell < MIN_LENGTH) continue;
    if (heights[head] - heights[cells[cells.length - 1]] < MIN_DROP) continue;
    const line = chaikin(
      clearOfRoads(
        trimHead(meander(soften(resample(cells.map(at), 4), 9), head), near),
        near,
      ),
      1,
    );
    if (line.length * 4 < MIN_LENGTH) continue;
    // Resampled evenly; the bed follows the ground, only ever going down
    const points: number[] = [];
    let carry = 0;
    let bed = Infinity;
    const sample = (x: number, z: number, k: number) => {
      const fi = Math.min(size - 1.001, Math.max(0, (x - origin) / cell));
      const fj = Math.min(size - 1.001, Math.max(0, (z - origin) / cell));
      const i = Math.floor(fi);
      const j = Math.floor(fj);
      const u = fi - i;
      const v = fj - j;
      const h =
        heights[j * size + i] * (1 - u) * (1 - v) +
        heights[j * size + i + 1] * u * (1 - v) +
        heights[(j + 1) * size + i] * (1 - u) * v +
        heights[(j + 1) * size + i + 1] * u * v;
      const drained = area[cells[Math.min(cells.length - 1, k)]];
      // Wider as the catchment grows: 3.5 m at the source, 9 m at the
      // mouth. At the spring, a round pool the water wells up into, then
      // a trickle out of it, widening over 40 m (it began full width, cut
      // square across)
      const along = (points.length / 4) * SPACING;
      const trickle = 0.3 + 0.7 * Math.min(1, along / 40) ** 0.8;
      const pool = 1 - Math.min(1, Math.max(0, (along - 3) / 11)) ** 2;
      const width =
        Math.min(9, 3.5 + 2.6 * Math.sqrt((drained * cell * cell) / 1e6)) *
          trickle *
          (1 - pool) +
        SPRING_POOL * pool;
      bed = Math.min(bed, h - 0.9 - width * 0.12);
      points.push(
        Math.round(x * 10) / 10,
        Math.round(z * 10) / 10,
        Math.round(bed * 100) / 100,
        Math.round(width * 10) / 10,
      );
    };
    for (let i = 0; i + 1 < line.length; i += 1) {
      const [ax, az] = line[i];
      const [bx, bz] = line[i + 1];
      const length = Math.hypot(bx - ax, bz - az);
      // Which grid cell this piece came from, for the width
      const k = Math.floor((i / line.length) * cells.length);
      let s = carry;
      for (; s < length; s += SPACING)
        sample(ax + ((bx - ax) * s) / length, az + ((bz - az) * s) / length, k);
      carry = s - length;
    }
    const [ex, ez] = line[line.length - 1];
    sample(ex, ez, cells.length - 1);
    streams.push({ points });
  }
  return streams;
}

export function streamsFromBaked(baked: BakedStream[]): Stream[] {
  return baked.map(({ points }) => {
    const n = points.length / 4;
    const stream: Stream = {
      xs: new Float32Array(n),
      zs: new Float32Array(n),
      beds: new Float32Array(n),
      widths: new Float32Array(n),
      distances: new Float32Array(n),
    };
    for (let k = 0; k < n; k += 1) {
      stream.xs[k] = points[k * 4];
      stream.zs[k] = points[k * 4 + 1];
      stream.beds[k] = points[k * 4 + 2];
      stream.widths[k] = points[k * 4 + 3];
      if (k > 0)
        stream.distances[k] =
          stream.distances[k - 1] +
          Math.hypot(
            stream.xs[k] - stream.xs[k - 1],
            stream.zs[k] - stream.zs[k - 1],
          );
    }
    return stream;
  });
}

/** Metres a road adds to the ground for the water: highest on it, none 40 m off */
const AVOID_HEIGHT = 8;
const AVOID_REACH = 40;

/** The `avoid` field of traceStreams, from road centrelines */
export function roadAvoidance(
  roads: { xs: ArrayLike<number>; zs: ArrayLike<number> }[],
  size: number,
  cell: number,
  origin: number,
): Float32Array {
  const avoid = new Float32Array(size * size);
  const reach = Math.ceil(AVOID_REACH / cell);
  for (const road of roads)
    for (let k = 0; k < road.xs.length; k += 1) {
      const ci = Math.round((road.xs[k] - origin) / cell);
      const cj = Math.round((road.zs[k] - origin) / cell);
      for (let j = cj - reach; j <= cj + reach; j += 1)
        for (let i = ci - reach; i <= ci + reach; i += 1) {
          if (i < 0 || j < 0 || i >= size || j >= size) continue;
          const d = Math.hypot(
            origin + i * cell - road.xs[k],
            origin + j * cell - road.zs[k],
          );
          if (d >= AVOID_REACH) continue;
          const t = 1 - d / AVOID_REACH;
          const index = j * size + i;
          avoid[index] = Math.max(avoid[index], AVOID_HEIGHT * t * t);
        }
    }
  return avoid;
}

/** Stream centrelines keep this far from a road's, m, but where they cross */
const ROAD_CLEARANCE = 17;

/** Road segments in buckets, for the nearest road to a point */
class RoadIndex {
  private readonly buckets = new Map<string, number[][]>();
  private static readonly SIZE = 50;

  constructor(roads: RoadLine[]) {
    for (const road of roads)
      for (let k = 0; k + 1 < road.xs.length; k += 1) {
        const segment = [
          road.xs[k],
          road.zs[k],
          road.xs[k + 1],
          road.zs[k + 1],
        ];
        const key = `${Math.floor((segment[0] + segment[2]) / 2 / RoadIndex.SIZE)},${Math.floor((segment[1] + segment[3]) / 2 / RoadIndex.SIZE)}`;
        const list = this.buckets.get(key) ?? [];
        list.push(segment);
        this.buckets.set(key, list);
      }
  }

  /** The nearest road point within ROAD_CLEARANCE, and which side of it the point is */
  nearest(x: number, z: number) {
    const bx = Math.floor(x / RoadIndex.SIZE);
    const bz = Math.floor(z / RoadIndex.SIZE);
    let best: {
      d: number;
      fx: number;
      fz: number;
      nx: number;
      nz: number;
      side: number;
    } | null = null;
    for (let dz = -1; dz <= 1; dz += 1)
      for (let dx = -1; dx <= 1; dx += 1)
        for (const [ax, az, cx, cz] of this.buckets.get(
          `${bx + dx},${bz + dz}`,
        ) ?? []) {
          const ex = cx - ax;
          const ez = cz - az;
          const length2 = ex * ex + ez * ez || 1;
          const t = Math.min(
            1,
            Math.max(0, ((x - ax) * ex + (z - az) * ez) / length2),
          );
          const fx = ax + ex * t;
          const fz = az + ez * t;
          const d = Math.hypot(x - fx, z - fz);
          if (d >= ROAD_CLEARANCE || (best && d >= best.d)) continue;
          const length = Math.sqrt(length2);
          const nx = -ez / length;
          const nz = ex / length;
          best = {
            d,
            fx,
            fz,
            nx,
            nz,
            side: Math.sign((x - fx) * nx + (z - fz) * nz) || 1,
          };
        }
    return best;
  }
}

/**
 * A source just above a road would only cross it and go on: the stream
 * starts below the road instead, its first metres dropped.
 */
function trimHead(line: [number, number][], roads: RoadIndex) {
  const reach = Math.min(line.length, 30);
  let last = -1;
  for (let k = 0; k < reach; k += 1)
    if (roads.nearest(line[k][0], line[k][1])) last = k;
  if (last < 0) return line;
  // Past the end of that first stretch by the road
  let k = last;
  while (k < line.length && roads.nearest(line[k][0], line[k][1])) k += 1;
  return line.slice(k);
}

/**
 * Where a stream runs along a road, moves it off to the side it came from;
 * where it crosses, the crossing is kept short and square: the stream runs
 * beside the road on its first side up to the middle of the stretch, then on
 * the far side, and the bridge is a single step across.
 */
function clearOfRoads(line: [number, number][], roads: RoadIndex) {
  const out = line.map((p) => [...p] as [number, number]);
  let k = 0;
  while (k < line.length) {
    if (!roads.nearest(line[k][0], line[k][1])) {
      k += 1;
      continue;
    }
    const start = k;
    while (k < line.length && roads.nearest(line[k][0], line[k][1])) k += 1;
    const end = k;
    // A stretch at the very start or end belongs to one side only
    const before =
      start > 0 ? roads.nearest(line[start][0], line[start][1]) : null;
    const after =
      end < line.length
        ? roads.nearest(line[end - 1][0], line[end - 1][1])
        : null;
    const entry = before?.side ?? after?.side ?? 1;
    const exit = after?.side ?? entry;
    const middle = Math.floor((start + end) / 2);
    // Crossing over: straight across, square to the road where the line
    // met it. Pushed aside up to the crossing, it ran along the road's
    // bank, buried in it, and turned under it at a right angle
    if (entry !== exit && start > 0 && end < line.length) {
      let cross = middle;
      let least = Infinity;
      for (let i = start; i < end; i += 1) {
        const near = roads.nearest(line[i][0], line[i][1]);
        if (near && near.d < least) {
          least = near.d;
          cross = i;
        }
      }
      const near = roads.nearest(line[cross][0], line[cross][1])!;
      const a: [number, number] = [
        near.fx + near.nx * entry * ROAD_CLEARANCE,
        near.fz + near.nz * entry * ROAD_CLEARANCE,
      ];
      const b: [number, number] = [
        near.fx + near.nx * exit * ROAD_CLEARANCE,
        near.fz + near.nz * exit * ROAD_CLEARANCE,
      ];
      const path = [line[start - 1], a, b, line[end]];
      const lengths = [0];
      for (let i = 1; i < path.length; i += 1)
        lengths.push(
          lengths[i - 1] +
            Math.hypot(
              path[i][0] - path[i - 1][0],
              path[i][1] - path[i - 1][1],
            ),
        );
      const total = lengths[lengths.length - 1];
      for (let i = start; i < end; i += 1) {
        const want = ((i - start + 1) / (end - start + 1)) * total;
        let seg = 1;
        while (seg < path.length - 1 && lengths[seg] < want) seg += 1;
        const t =
          (want - lengths[seg - 1]) / (lengths[seg] - lengths[seg - 1] || 1);
        out[i] = [
          path[seg - 1][0] + (path[seg][0] - path[seg - 1][0]) * t,
          path[seg - 1][1] + (path[seg][1] - path[seg - 1][1]) * t,
        ];
      }
      continue;
    }
    for (let i = start; i < end; i += 1) {
      const near = roads.nearest(line[i][0], line[i][1]);
      if (!near) continue;
      const side = entry === exit || i < middle ? entry : exit;
      out[i] = [
        near.fx + near.nx * side * ROAD_CLEARANCE,
        near.fz + near.nz * side * ROAD_CLEARANCE,
      ];
    }
  }
  return out;
}

/** Where a stream passes under a road */
export interface Crossing {
  /** Where the stream meets the road's centreline */
  x: number;
  z: number;
  /** The road's height there */
  y: number;
  /** Unit vector along the road */
  dx: number;
  dz: number;
  /** m along the road the opening spans */
  span: number;
  bed: number;
  width: number;
  /** A stone bridge over a real stream; a culvert under the road for a small one or at a junction */
  kind: 'bridge' | 'culvert';
}

/** A stream this wide or wider gets a bridge, m */
const BRIDGE_WIDTH = 5;
/** The banks each side of a stream's bed, m, for its width */
export const streamBank = (width: number) => 1.5 + width * 0.35;
/**
 * A bed cut deeper than its banks allow opens into a small valley instead:
 * banks this many metres wide per metre of depth, up to STREAM_BANK_MAX
 * (wide enough that a stream cutting 20 m through a rise runs in a valley
 * with sloping sides, not down a shaft)
 */
export const STREAM_BANK_SLOPE = 1.5;
export const STREAM_BANK_MAX = 40;

export function findCrossings(
  streams: Stream[],
  roads: {
    xs: Float32Array;
    zs: Float32Array;
    ys: Float32Array;
    edge: { id: string };
  }[],
): Crossing[] {
  // Road segments by 50 m bucket
  const BUCKET = 50;
  const buckets = new Map<string, [number, number][]>();
  roads.forEach((road, ri) => {
    for (let r = 0; r + 1 < road.xs.length; r += 1) {
      const key = `${Math.floor(road.xs[r] / BUCKET)},${Math.floor(road.zs[r] / BUCKET)}`;
      const list = buckets.get(key) ?? [];
      list.push([ri, r]);
      buckets.set(key, list);
    }
  });
  const crossings: Crossing[] = [];
  for (const stream of streams)
    for (let k = 0; k + 1 < stream.xs.length; k += 1) {
      const ax = stream.xs[k];
      const az = stream.zs[k];
      const bx = stream.xs[k + 1];
      const bz = stream.zs[k + 1];
      const qx = Math.floor(ax / BUCKET);
      const qz = Math.floor(az / BUCKET);
      for (let oz = -1; oz <= 1; oz += 1)
        for (let ox = -1; ox <= 1; ox += 1)
          for (const [ri, r] of buckets.get(`${qx + ox},${qz + oz}`) ?? []) {
            const road = roads[ri];
            const cx = road.xs[r];
            const cz = road.zs[r];
            const ex = road.xs[r + 1] - cx;
            const ez = road.zs[r + 1] - cz;
            const sx = bx - ax;
            const sz = bz - az;
            const denominator = sx * ez - sz * ex;
            if (Math.abs(denominator) < 1e-9) continue;
            const t = ((cx - ax) * ez - (cz - az) * ex) / denominator;
            const u = ((cx - ax) * sz - (cz - az) * sx) / denominator;
            // Half-open: a crossing on a shared vertex counts once
            if (t < 0 || t >= 1 || u < 0 || u >= 1) continue;
            const length = Math.hypot(ex, ez);
            const dx = ex / length;
            const dz = ez / length;
            const x = ax + sx * t;
            const z = az + sz * t;
            const width = stream.widths[k];
            // The stream's direction against the road's: a skewed crossing spans more road
            const sine = Math.abs(
              (sx * dz - sz * dx) / (Math.hypot(sx, sz) || 1),
            );
            const span = Math.min(
              42,
              Math.max(
                10,
                (width + 2 * streamBank(width)) / Math.max(0.35, sine),
              ),
            );
            // Another road close by: a junction, where only a culvert fits
            const junction = roads.some(
              (other) =>
                other !== road &&
                other.xs.some(
                  (ox, i) =>
                    Math.hypot(ox - x, other.zs[i] - z) < span * 0.8 + 12,
                ),
            );
            // Once per crossing, however the segments fall
            if (crossings.some((c) => Math.hypot(c.x - x, c.z - z) < 6))
              continue;
            crossings.push({
              x,
              z,
              y: road.ys[r] + (road.ys[r + 1] - road.ys[r]) * u,
              dx,
              dz,
              span,
              bed: stream.beds[k],
              width,
              kind: width >= BRIDGE_WIDTH && !junction ? 'bridge' : 'culvert',
            });
          }
    }
  return crossings;
}

/** How steeply a lowered bed climbs back to its own upstream, m per m */
const UPSTREAM_CLIMB = 0.3;

/** The pool at a stream's spring, m across */
export const SPRING_POOL = 5.5;

/** Water this far under a road at the least, m: under a bridge's arch */
export const UNDER_ROAD_CLEARANCE = 2.4;

/**
 * Digs each stream's bed down where it passes under a road, so its water
 * runs under the bridge's arch or into the culvert, never over the road:
 * the bed lowered over the crossing and some way either side, climbing
 * back upstream as steeply as a mountain stream falls (a gentler climb
 * dug trenches a kilometre long down the slopes), and kept from rising
 * anywhere downstream
 */
export function clearUnderRoads(
  baked: BakedStream[],
  roads: Parameters<typeof findCrossings>[1],
): BakedStream[] {
  const streams = streamsFromBaked(baked);
  const crossings = findCrossings(streams, roads);
  for (const c of crossings) {
    // The stream and its sample at the crossing
    let best = { s: -1, k: 0, d: Infinity };
    streams.forEach((stream, s) => {
      for (let k = 0; k < stream.xs.length; k += 1) {
        const d = Math.hypot(stream.xs[k] - c.x, stream.zs[k] - c.z);
        if (d < best.d) best = { s, k, d };
      }
    });
    if (best.s < 0) continue;
    const stream = streams[best.s];
    const at = stream.distances[best.k];
    const top = c.y - UNDER_ROAD_CLEARANCE;
    const n = stream.xs.length;
    for (let k = 0; k < n; k += 1) {
      const level = top - 0.3 - stream.widths[k] * 0.03;
      // Flat over the crossing and its banks, then rising upstream
      const off = at - stream.distances[k];
      const reach = c.span / 2 + 15;
      const allowed =
        off > reach ? level + (off - reach) * UPSTREAM_CLIMB : level;
      stream.beds[k] = Math.min(stream.beds[k], allowed);
    }
    for (let k = 1; k < n; k += 1)
      stream.beds[k] = Math.min(stream.beds[k], stream.beds[k - 1]);
  }
  return streams.map((stream) => ({
    // Rounded as traced (see traceStreams): Float32 noise stays out of the file
    points: Array.from(stream.xs, (x, k) => [
      Math.round(x * 10) / 10,
      Math.round(stream.zs[k] * 10) / 10,
      Math.round(stream.beds[k] * 100) / 100,
      Math.round(stream.widths[k] * 10) / 10,
    ]).flat(),
  }));
}
