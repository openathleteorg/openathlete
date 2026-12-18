import { noise2d } from '../scene/random';
import {
  EDGES,
  NODES,
  type PlanEdge,
  type Point,
  type Serpentine,
} from './plan';
import type { Relief } from './relief';
import { centripetal } from './spline';

/**
 * The island's roads, from the plan's control points: centrelines through
 * them, heights from the relief, smoothed and held to each road's maximum
 * grade. The terrain is then cut and filled to meet them.
 */

export type RoadEdge = PlanEdge;
export { EDGES, NODES };

/** Metres between two samples along a road */
export const ROAD_STEP = 4;
/** Half the width of the tarmac, m */
export const ROAD_HALF_WIDTH = 3.2;
/** No road runs closer to the sea than this, m */
const MIN_ROAD_HEIGHT = 2.5;

export interface RoadSegment {
  edge: RoadEdge;
  /** Samples every ROAD_STEP metres (the last may be closer) */
  xs: Float32Array;
  ys: Float32Array;
  zs: Float32Array;
  /** m from the edge's start */
  distances: Float32Array;
  length: number;
}

/**
 * Where on the line from `p` up the slope (direction `u`) the relief is at
 * height `h`: the crossing nearest `guess`, found by a scan then bisection.
 */
function contour(
  relief: Relief,
  p: Point,
  u: Point,
  h: number,
  reach: number,
  guess: number,
) {
  const f = (t: number) => relief.height(p[0] + u[0] * t, p[1] + u[1] * t) - h;
  let best: number | null = null;
  let closest = { t: 0, error: Infinity };
  let previous = f(-reach);
  for (let t = -reach + 15; t <= reach; t += 15) {
    const value = f(t);
    if (Math.abs(value) < closest.error)
      closest = { t, error: Math.abs(value) };
    if (previous <= 0 !== value <= 0) {
      let low = t - 15;
      let high = t;
      for (let k = 0; k < 18; k += 1) {
        const mid = (low + high) / 2;
        if (f(low) <= 0 === f(mid) <= 0) low = mid;
        else high = mid;
      }
      const crossing = (low + high) / 2;
      if (best === null || Math.abs(crossing - guess) < Math.abs(best - guess))
        best = crossing;
    }
    previous = value;
  }
  return best ?? closest.t;
}

/** m between two legs of a serpentine, at the least */
const LEG_SEPARATION = 48;

/**
 * The serpentine's line: legs on the contours, rounded hairpins between.
 * The first leg leaves from right below (or above) where the road comes
 * from, the last one stops right by where it goes: no loop at either end.
 * A leg is added when the count would bring the road in on the wrong side.
 */
function serpentineLine(
  relief: Relief,
  serpentine: Serpentine,
  heights: [number, number],
  start: Point,
  end: Point,
): Point[] {
  let [a, b] = serpentine.across;
  const project = (p: Point) => {
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    return Math.min(
      1,
      Math.max(
        0,
        ((p[0] - a[0]) * ex + (p[1] - a[1]) * ez) / (ex * ex + ez * ez),
      ),
    );
  };
  // Run the first leg towards the far side
  if (project(start) > 0.5) [a, b] = [b, a];
  const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n: Point = [(b[0] - a[0]) / span, (b[1] - a[1]) / span];
  const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let u: Point = [-n[1], n[0]];
  if (
    relief.height(mid[0] + u[0] * 300, mid[1] + u[1] * 300) <
    relief.height(mid[0] - u[0] * 300, mid[1] - u[1] * 300)
  )
    u = [-u[0], -u[1]];
  const [h0, h1] = serpentine.heights ?? heights;
  const s0 = project(start);
  const s1 = project(end);
  let legs = serpentine.legs;
  // The last leg must run towards the end: even legs end going A to B
  const lastForward = (count: number) => (count - 1) % 2 === 0;
  const towardsEnd = (count: number) =>
    lastForward(count) ? s1 > 0.25 : s1 < 0.75;
  if (legs > 1 && !towardsEnd(legs)) legs += 1;
  // Each leg's start and end along the span
  const spans = Array.from({ length: legs }, (_, leg) => {
    const forward = leg % 2 === 0;
    const from = leg === 0 ? s0 : forward ? 0 : 1;
    const to = leg === legs - 1 ? s1 : forward ? 1 : 0;
    return { from, to, length: Math.abs(to - from) };
  });
  const total = spans.reduce((sum, leg) => sum + leg.length, 0) || 1;

  const points: Point[] = [];
  let guess = 0;
  let done = 0;
  const climbing = h1 >= h0 ? 1 : -1;
  let previous: Map<number, number> | null = null;
  const STEP = 60 / span;
  spans.forEach((leg, index) => {
    const steps = Math.max(2, Math.round(leg.length / STEP));
    const current = new Map<number, number>();
    for (let k = index ? 1 : 0; k <= steps; k += 1) {
      const f = k / steps;
      const s = leg.from + (leg.to - leg.from) * f;
      const h = h0 + ((h1 - h0) * (done + leg.length * f)) / total;
      const p: Point = [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
      guess = contour(relief, p, u, h, serpentine.reach, guess);
      // Legs held apart, away from the bends
      const slot = Math.round(s * 1000);
      const below = previous
        ? [...previous.entries()].find(
            ([key]) => Math.abs(key - slot) < 30,
          )?.[1]
        : undefined;
      const inBend = Math.min(s, 1 - s) * span < 70;
      if (below !== undefined && !inBend)
        guess =
          climbing > 0
            ? Math.max(guess, below + LEG_SEPARATION)
            : Math.min(guess, below - LEG_SEPARATION);
      current.set(slot, guess);
      points.push([p[0] + u[0] * guess, p[1] + u[1] * guess]);
    }
    done += leg.length;
    previous = current;
    // The hairpin: out past the leg's end and round
    if (index + 1 < spans.length) {
      const last = points[points.length - 1];
      const out = leg.to > leg.from ? 1 : -1;
      points.push([
        last[0] + n[0] * out * 24 + u[0] * 9 * climbing,
        last[1] + n[1] * out * 24 + u[1] * 9 * climbing,
      ]);
    }
  });
  return points;
}

/** A junction's height for laying out climbs: set by the plan, else the ground's */
const roughHeight = (relief: Relief, id: string, at: Point) =>
  NODES.find((node) => node.id === id)?.height ??
  Math.max(MIN_ROAD_HEIGHT, relief.height(at[0], at[1]));

/** Junctions, the ones set by a climb moved to where it ends */
function nodePositions(relief: Relief): Map<string, Point> {
  const positions = new Map(NODES.map((node) => [node.id, node.at]));
  for (const node of NODES) {
    if (!node.snapTo) continue;
    const edge = EDGES.find((e) => e.id === node.snapTo);
    if (!edge?.serpentine) continue;
    const from = positions.get(edge.from)!;
    const line = serpentineLine(
      relief,
      edge.serpentine,
      [
        roughHeight(relief, edge.from, from),
        roughHeight(relief, edge.to, node.at),
      ],
      edge.via[edge.via.length - 1] ?? from,
      node.at,
    );
    positions.set(node.id, line[line.length - 1]);
  }
  return positions;
}

/** The edge's centreline, a centripetal Catmull-Rom spline through its points */
function centreline(
  edge: RoadEdge,
  relief: Relief,
  nodes: Map<string, Point>,
  heightOf: (id: string, at: Point) => number = (id, at) =>
    roughHeight(relief, id, at),
): Point[] {
  const a = nodes.get(edge.from)!;
  const b = nodes.get(edge.to)!;
  const points: Point[] = [
    a,
    ...edge.via,
    ...(edge.serpentine
      ? serpentineLine(
          relief,
          edge.serpentine,
          [heightOf(edge.from, a), heightOf(edge.to, b)],
          edge.via[edge.via.length - 1] ?? a,
          edge.after?.[0] ?? b,
        )
      : []),
    ...(edge.after ?? []),
    b,
  ].filter(
    // No two points on top of each other: the spline would knot
    (p, i, all) =>
      i === 0 || Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > 4,
  );
  // Phantom ends, mirrored, so the spline reaches the junctions
  const first = points[0];
  const second = points[1];
  const last = points[points.length - 1];
  const before = points[points.length - 2];
  const all: Point[] = [
    [2 * first[0] - second[0], 2 * first[1] - second[1]],
    ...points,
    [2 * last[0] - before[0], 2 * last[1] - before[1]],
  ];
  const dense: Point[] = [];
  for (let i = 1; i < all.length - 2; i += 1) {
    const span = Math.hypot(
      all[i + 1][0] - all[i][0],
      all[i + 1][1] - all[i][1],
    );
    const steps = Math.max(4, Math.ceil(span / 2));
    for (let s = 0; s < steps; s += 1)
      dense.push(
        centripetal(all[i - 1], all[i], all[i + 1], all[i + 2], s / steps),
      );
  }
  dense.push(last);
  return dense;
}

/** Even samples along a polyline */
function resample(dense: [number, number][], step: number) {
  const cumulative = [0];
  for (let i = 1; i < dense.length; i += 1)
    cumulative.push(
      cumulative[i - 1] +
        Math.hypot(
          dense[i][0] - dense[i - 1][0],
          dense[i][1] - dense[i - 1][1],
        ),
    );
  const length = cumulative[cumulative.length - 1];
  const count = Math.ceil(length / step) + 1;
  const xs = new Float32Array(count);
  const zs = new Float32Array(count);
  const distances = new Float32Array(count);
  let j = 1;
  for (let k = 0; k < count; k += 1) {
    const d = Math.min(length, k * step);
    while (j < dense.length - 1 && cumulative[j] < d) j += 1;
    const t =
      (d - cumulative[j - 1]) /
      Math.max(1e-9, cumulative[j] - cumulative[j - 1]);
    xs[k] = dense[j - 1][0] + (dense[j][0] - dense[j - 1][0]) * t;
    zs[k] = dense[j - 1][1] + (dense[j][1] - dense[j - 1][1]) * t;
    distances[k] = d;
  }
  return { xs, zs, distances, length };
}

/**
 * A road never crosses itself: where its line loops over its own track (a
 * lasso at a serpentine's end), the loop is cut out at the crossing.
 */
export function untangle(points: Point[]): Point[] {
  let line = points;
  for (let round = 0; round < 8; round += 1) {
    let cut: { i: number; j: number; at: Point } | null = null;
    // Coarse boxes first: most segment pairs are far apart
    for (let i = 0; i + 1 < line.length && !cut; i += 1) {
      const [ax, az] = line[i];
      const [bx, bz] = line[i + 1];
      for (let j = i + 2; j + 1 < line.length; j += 1) {
        const [cx, cz] = line[j];
        const [dx, dz] = line[j + 1];
        if (
          Math.max(cx, dx) < Math.min(ax, bx) ||
          Math.min(cx, dx) > Math.max(ax, bx) ||
          Math.max(cz, dz) < Math.min(az, bz) ||
          Math.min(cz, dz) > Math.max(az, bz)
        )
          continue;
        const rx = bx - ax;
        const rz = bz - az;
        const sx = dx - cx;
        const sz = dz - cz;
        const denominator = rx * sz - rz * sx;
        if (Math.abs(denominator) < 1e-12) continue;
        const t = ((cx - ax) * sz - (cz - az) * sx) / denominator;
        const u = ((cx - ax) * rz - (cz - az) * rx) / denominator;
        // Strictly inside both: a loop's ends touching is not a crossing
        const e = 1e-6;
        if (t <= e || t >= 1 - e || u <= e || u >= 1 - e) continue;
        cut = { i, j, at: [ax + rx * t, az + rz * t] };
        break;
      }
    }
    if (!cut) return line;
    line = [...line.slice(0, cut.i + 1), cut.at, ...line.slice(cut.j + 1)];
  }
  return line;
}

/** The tightest bend a road may take, m on its centreline: a hairpin's */
export const MIN_RADIUS = 11;

/**
 * Fairs a road's line the way a surveyor would set it out: Taubin smoothing
 * takes the small wobbles out without shrinking the bends (a pass in, a
 * slightly stronger pass back out), then any bend tighter than MIN_RADIUS
 * is eased open, spreading its turn over more road. The ends stay on their
 * junctions.
 */
export function fair(xs: Float32Array, zs: Float32Array, step: number) {
  const loose = untangle(Array.from(xs, (v, i) => [v, zs[i]] as Point));
  let n = loose.length;
  let x = Float64Array.from(loose, (p) => p[0]);
  let z = Float64Array.from(loose, (p) => p[1]);
  const relax = (weight: number) => {
    const px = Float64Array.from(x);
    const pz = Float64Array.from(z);
    for (let i = 1; i < n - 1; i += 1) {
      x[i] = px[i] + weight * ((px[i - 1] + px[i + 1]) / 2 - px[i]);
      z[i] = pz[i] + weight * ((pz[i - 1] + pz[i + 1]) / 2 - pz[i]);
    }
  };
  for (let pass = 0; pass < 12; pass += 1) {
    relax(0.5);
    relax(-0.53);
  }
  // Then bends tighter than MIN_RADIUS are opened. Along the line, by its
  // heading: the turn a sample takes over its limit is passed on to its
  // neighbours until none is over, the line rebuilt from the headings (so
  // it cannot kink), and the end brought back onto its junction.
  // Evenly spaced first: smoothing bunches samples up in the bends, and a
  // turn allowed per sample is only a radius if samples are `step` apart
  const even = resample(
    Array.from(x, (v, i) => [v, z[i]] as [number, number]),
    step,
  );
  const m = even.xs.length;
  x = Float64Array.from(even.xs);
  z = Float64Array.from(even.zs);
  n = m;
  const lengths = new Float64Array(n - 1);
  const headings = new Float64Array(n - 1);
  for (let i = 0; i + 1 < n; i += 1) {
    lengths[i] = Math.hypot(x[i + 1] - x[i], z[i + 1] - z[i]);
    headings[i] = Math.atan2(z[i + 1] - z[i], x[i + 1] - x[i]);
  }
  const turns = new Float64Array(Math.max(0, n - 2));
  for (let i = 0; i < turns.length; i += 1) {
    let d = headings[i + 1] - headings[i];
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    turns[i] = d;
  }
  const limit = step / MIN_RADIUS;
  for (let pass = 0; pass < 100000; pass += 1) {
    let over = false;
    for (let i = 0; i < turns.length; i += 1) {
      const excess = Math.abs(turns[i]) - limit;
      if (excess <= 1e-6) continue;
      over = true;
      const e = Math.sign(turns[i]) * excess;
      turns[i] -= e;
      // Shared out; at the ends it all goes inwards
      if (i === 0) turns[1] += e;
      else if (i === turns.length - 1) turns[i - 1] += e;
      else {
        turns[i - 1] += e / 2;
        turns[i + 1] += e / 2;
      }
    }
    if (!over) break;
  }
  const end = [x[n - 1], z[n - 1]];
  let heading = headings[0];
  for (let i = 0; i + 1 < n; i += 1) {
    if (i > 0) heading += turns[i - 1];
    x[i + 1] = x[i] + Math.cos(heading) * lengths[i];
    z[i + 1] = z[i] + Math.sin(heading) * lengths[i];
  }
  // The small drift that opening the bends left at the end, spread along
  let total = 0;
  const along = new Float64Array(n);
  for (let i = 1; i < n; i += 1) along[i] = total += lengths[i - 1];
  const ex = end[0] - x[n - 1];
  const ez = end[1] - z[n - 1];
  for (let i = 1; i < n; i += 1) {
    x[i] += (ex * along[i]) / total;
    z[i] += (ez * along[i]) / total;
  }
  return { xs: Float32Array.from(x), zs: Float32Array.from(z) };
}

/** A moving average over ±`radius` samples, the ends held */
function smooth(values: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    let sum = 0;
    let count = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const j = Math.min(values.length - 1, Math.max(0, i + k));
      sum += values[j];
      count += 1;
    }
    out[i] = sum / count;
  }
  out[0] = values[0];
  out[values.length - 1] = values[values.length - 1];
  return out;
}

/**
 * Holds every step between two samples to the grade limit, the ends fixed:
 * a pass forward and a pass back, repeated, pull the road under the limit
 * the way an engineer would cut a hill and fill a hollow.
 */
export function limitGrade(
  ys: Float32Array,
  distances: Float32Array,
  maxGrade: number,
  pinnedEnds = true,
): Float32Array {
  const out = Float32Array.from(ys);
  const last = out.length - 1;
  const first = pinnedEnds ? 1 : 0;
  const end = pinnedEnds ? last - 1 : last;
  const clamp = (i: number, j: number) => {
    const limit = maxGrade * Math.abs(distances[i] - distances[j]);
    out[i] = Math.min(out[j] + limit, Math.max(out[j] - limit, out[i]));
  };
  for (let pass = 0; pass < 8; pass += 1) {
    for (let i = Math.max(1, first); i <= end; i += 1) clamp(i, i - 1);
    for (let i = Math.min(last - 1, end); i >= first; i -= 1) clamp(i, i + 1);
  }
  return out;
}

/**
 * A mountain road's heights from one end to the other, as real ones climb:
 * never one even grade, but stretches steeper and easier in turn (a ramp
 * out of a village, a replat, a false flat, the last kilometre's kick),
 * easing round the hairpins where the road turns on itself. Exactly h0 to
 * h1, never over the road's grade limit.
 *
 * The grade at each sample is a weight (a slow and a quicker noise, less
 * in the bends), the heights the weights' running sum scaled to the climb;
 * weights over the limit are capped and the rest raised until it fits
 */
/** How far a ramp may go over a road's grade limit */
export const PEAK = 1.3;

function organicClimb(
  xs: Float32Array,
  zs: Float32Array,
  distances: Float32Array,
  h0: number,
  h1: number,
  maxGrade: number,
  id: string,
): Float32Array {
  const n = xs.length;
  const ys = new Float32Array(n);
  const rise = h1 - h0;
  if (n < 3 || Math.abs(rise) < 1) {
    for (let i = 0; i < n; i += 1)
      ys[i] = h0 + (rise * distances[i]) / (distances[n - 1] || 1);
    return ys;
  }
  let seed = 0;
  for (let i = 0; i < id.length; i += 1)
    seed = (seed * 31 + id.charCodeAt(i)) | 0;
  const slow = noise2d(seed);
  const quick = noise2d(seed + 7);
  // How much the road turns here: hairpins ease the grade
  const turn = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const a = Math.max(0, i - 4);
    const b = Math.min(n - 1, i + 4);
    const h1x = xs[i] - xs[a];
    const h1z = zs[i] - zs[a];
    const h2x = xs[b] - xs[i];
    const h2z = zs[b] - zs[i];
    const angle = Math.abs(
      Math.atan2(h1x * h2z - h1z * h2x, h1x * h2x + h1z * h2z),
    );
    turn[i] = Math.min(1, angle / 1.2);
  }
  const step = new Float32Array(n);
  for (let i = 1; i < n; i += 1) {
    const s = distances[i];
    // Stretches of half a kilometre to two, and quicker changes on them
    const v = 0.8 * slow(s / 1200, 0.37) + 0.4 * quick(s / 340, 0.71);
    let w = Math.exp(1.25 * v) * (1 - 0.55 * turn[i]);
    // Easing in from the valley and out over the top
    const fromStart = s / 250;
    const fromEnd = (distances[n - 1] - s) / 180;
    w *= 0.35 + 0.65 * Math.min(1, fromStart, fromEnd);
    step[i] = Math.max(0.05, w) * (distances[i] - distances[i - 1]);
  }
  // Scale to the climb; cap each step at the limit and spread what it
  // loses over the others
  const total = Math.abs(rise);
  // The plan's limit is what the road holds to on the whole: a ramp may
  // go over it for a few hundred metres, as on any real col
  const limit = (i: number) =>
    maxGrade * PEAK * (distances[i] - distances[i - 1]);
  for (let round = 0; round < 30; round += 1) {
    let sum = 0;
    for (let i = 1; i < n; i += 1) sum += step[i];
    const scale = total / sum;
    let over = false;
    for (let i = 1; i < n; i += 1) {
      step[i] *= scale;
      if (step[i] > limit(i)) {
        step[i] = limit(i);
        over = true;
      }
    }
    if (!over) break;
  }
  let sum = 0;
  for (let i = 1; i < n; i += 1) sum += step[i];
  ys[0] = h0;
  let acc = 0;
  for (let i = 1; i < n; i += 1) {
    acc += step[i];
    ys[i] = h0 + (Math.sign(rise) * total * acc) / sum;
  }
  return ys;
}

/**
 * A road over a hill steeper than it may climb is held to its limit, and
 * comes out one even ramp. Each such stretch is laid again as a climb is,
 * ramps and easings between the same two heights
 */
function naturalise(
  ys: Float32Array,
  xs: Float32Array,
  zs: Float32Array,
  distances: Float32Array,
  maxGrade: number,
  id: string,
): Float32Array {
  const out = Float32Array.from(ys);
  const n = ys.length;
  const grade = (i: number) =>
    (ys[i] - ys[i - 1]) / (distances[i] - distances[i - 1] || 1);
  let start = -1;
  let sign = 0;
  for (let i = 1; i <= n; i += 1) {
    const g = i < n ? grade(i) : 0;
    const at = Math.abs(g) > maxGrade * 0.85 ? Math.sign(g) : 0;
    if (at !== 0 && at === sign) continue;
    if (start >= 0 && distances[i - 1] - distances[start] > 200) {
      const a = Math.max(0, start - 15);
      const b = Math.min(n - 1, i - 1 + 15);
      const run = organicClimb(
        xs.subarray(a, b + 1),
        zs.subarray(a, b + 1),
        distances.subarray(a, b + 1).map((d) => d - distances[a]),
        ys[a],
        ys[b],
        maxGrade,
        `${id}:${a}`,
      );
      out.set(run, a);
    }
    start = at !== 0 ? i - 1 : -1;
    sign = at;
  }
  return out;
}

/**
 * Every road: its line through the plan's points, its heights from the
 * relief (terrain roads) or evenly graded between its ends (mountain roads),
 * then held under its maximum grade. Junctions sit where their roads would
 * naturally arrive, unless the plan sets their height (cols).
 */
export function buildRoads(relief: Relief): RoadSegment[] {
  const nodes = nodePositions(relief);
  const lineOf = (
    edge: RoadEdge,
    heightOf?: (id: string, at: Point) => number,
  ) => {
    // Faired on a fine line, then set out at the road's step
    const rough = resample(centreline(edge, relief, nodes, heightOf), 2);
    // Opening a bend can bring a loop's legs back across: fair until clean
    let faired = fair(rough.xs, rough.zs, 2);
    for (let round = 0; round < 3; round += 1) {
      const points = Array.from(
        faired.xs,
        (fx, i) => [fx, faired.zs[i]] as Point,
      );
      if (untangle(points).length === points.length) break;
      const again = resample(untangle(points), 2);
      faired = fair(again.xs, again.zs, 2);
    }
    const line = resample(
      Array.from(faired.xs, (fx, i) => [fx, faired.zs[i]] as [number, number]),
      ROAD_STEP,
    );
    const ground = new Float32Array(line.xs.length);
    for (let i = 0; i < ground.length; i += 1)
      ground[i] = Math.max(
        MIN_ROAD_HEIGHT,
        relief.height(line.xs[i], line.zs[i]),
      );
    // ±40 m of smoothing, twice: no bumps a rider would feel as noise
    return { edge, ...line, smoothed: smooth(smooth(ground, 10), 10) };
  };

  // Junction heights first, from the roads that follow the land: climbs
  // are then laid out to arrive exactly there
  const terrainLines = EDGES.filter((edge) => edge.profile !== 'graded').map(
    (edge) => lineOf(edge),
  );
  const fixed = new Map(
    NODES.filter((node) => node.height !== undefined).map((node) => [
      node.id,
      node.height!,
    ]),
  );
  const sums = new Map<string, { sum: number; count: number }>();
  const add = (id: string, height: number) => {
    if (fixed.has(id)) return;
    const entry = sums.get(id) ?? { sum: 0, count: 0 };
    entry.sum += height;
    entry.count += 1;
    sums.set(id, entry);
  };
  for (const line of terrainLines) {
    const free = limitGrade(
      line.smoothed,
      line.distances,
      line.edge.maxGrade,
      false,
    );
    add(line.edge.from, free[0]);
    add(line.edge.to, free[free.length - 1]);
  }
  const heights = new Map(fixed);
  for (const [id, { sum, count }] of sums)
    heights.set(id, Math.max(MIN_ROAD_HEIGHT, sum / count));
  for (const node of NODES)
    if (!heights.has(node.id))
      heights.set(
        node.id,
        Math.max(MIN_ROAD_HEIGHT, relief.height(node.at[0], node.at[1])),
      );

  // Every road must be able to climb from one junction to the other: where
  // the land sets two ends further apart than it can, the junctions not
  // set by the plan are drawn towards each other
  for (let round = 0; round < 40; round += 1) {
    let moved = false;
    for (const line of terrainLines) {
      const { from, to } = line.edge;
      const a = heights.get(from)!;
      const b = heights.get(to)!;
      const room = line.edge.maxGrade * 1.1 * line.length;
      const excess = Math.abs(b - a) - room;
      if (excess <= 0.5) continue;
      const fa = fixed.has(from);
      const fb = fixed.has(to);
      if (fa && fb) continue;
      const toward = Math.sign(b - a);
      const shareA = fa ? 0 : fb ? 1 : 0.5;
      heights.set(from, a + toward * excess * shareA);
      heights.set(to, b - toward * excess * (1 - shareA));
      moved = true;
    }
    if (!moved) break;
  }
  const byId = new Map(terrainLines.map((line) => [line.edge.id, line]));
  const lines = EDGES.map(
    (edge) => byId.get(edge.id) ?? lineOf(edge, (id) => heights.get(id)!),
  );

  const segments = lines.map(
    ({ edge, xs, zs, distances, length, smoothed }) => {
      const h0 = heights.get(edge.from)!;
      const h1 = heights.get(edge.to)!;
      let ys: Float32Array;
      if (edge.profile === 'graded') {
        ys = organicClimb(xs, zs, distances, h0, h1, edge.maxGrade, edge.id);
      } else {
        ys = Float32Array.from(smoothed);
        ys[0] = h0;
        ys[ys.length - 1] = h1;
        ys = naturalise(
          limitGrade(ys, distances, edge.maxGrade),
          xs,
          zs,
          distances,
          edge.maxGrade,
          edge.id,
        );
      }
      return {
        edge,
        xs,
        ys: limitGrade(ys, distances, edge.maxGrade * PEAK),
        zs,
        distances,
        length,
      };
    },
  );
  shapeJunctions(segments);
  return segments;
}

/** How far back from a junction its arms are reshaped, m */
const APPROACH = 60;
/** A side road meets the main one at this angle at least, rad */
const MIN_JUNCTION_ANGLE = (72 * Math.PI) / 180;

/** Which roads meet at a junction, and how the main road runs through it */
export interface JunctionArms {
  node: string;
  arms: { road: RoadSegment; atEnd: boolean; dx: number; dz: number }[];
  /** The two arms the main road runs through, when there is one */
  main: [number, number] | null;
}

/** An arm's way out of its junction, from the samples over its first 12 m */
function armDirection(road: RoadSegment, atEnd: boolean): [number, number] {
  const n = road.xs.length;
  const k0 = atEnd ? n - 1 : 0;
  const k1 = atEnd ? Math.max(0, n - 4) : Math.min(n - 1, 3);
  const dx = road.xs[k1] - road.xs[k0];
  const dz = road.zs[k1] - road.zs[k0];
  const l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}

/** The junctions: their arms, and the main road through each */
export function junctions(roads: RoadSegment[]): JunctionArms[] {
  return NODES.map((node) => {
    const arms = roads.flatMap((road) => {
      const out: JunctionArms['arms'] = [];
      for (const atEnd of [false, true]) {
        if ((atEnd ? road.edge.to : road.edge.from) !== node.id) continue;
        const [dx, dz] = armDirection(road, atEnd);
        out.push({ road, atEnd, dx, dz });
      }
      return out;
    });
    // The main road: the two arms most nearly in line, if near enough
    let main: [number, number] | null = null;
    // Two roads meeting are always one road carrying on
    let straightest = arms.length === 2 ? 2 : -0.55;
    // A climb is never the main road where it meets a valley or coast road
    const climbs = (k: number) =>
      arms[k].road.edge.profile === 'graded' &&
      arms.some((other) => other.road.edge.profile !== 'graded');
    for (let a = 0; a < arms.length; a += 1)
      for (let b = a + 1; b < arms.length; b += 1) {
        const dot =
          arms[a].dx * arms[b].dx +
          arms[a].dz * arms[b].dz +
          (climbs(a) || climbs(b) ? 1 : 0);
        if (dot < straightest) {
          straightest = dot;
          main = [a, b];
        }
      }
    return { node: node.id, arms, main };
  }).filter((junction) => junction.arms.length >= 2);
}

/**
 * Bends an arm's last metres so it leaves its junction along `want` and
 * rejoins its own line `APPROACH` metres out, on a cubic Hermite curve.
 */
function bendArm(
  road: RoadSegment,
  atEnd: boolean,
  want: [number, number],
  distance = APPROACH,
) {
  const n = road.xs.length;
  const reach = Math.min(distance, road.length * 0.3);
  const count = Math.max(2, Math.round(reach / ROAD_STEP));
  if (count >= n - 1) return;
  // Indices from the junction outwards
  const index = (i: number) => (atEnd ? n - 1 - i : i);
  const p0: Point = [road.xs[index(0)], road.zs[index(0)]];
  const p1: Point = [road.xs[index(count)], road.zs[index(count)]];
  const after = index(count + 1);
  const t1 = [road.xs[after] - p1[0], road.zs[after] - p1[1]];
  const l1 = Math.hypot(t1[0], t1[1]) || 1;
  const span = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  // Tangents of half the span: long enough to carry the direction, short
  // enough not to overshoot where the road turns hard
  const m0 = [want[0] * span * 0.8, want[1] * span * 0.8];
  const m1 = [(t1[0] / l1) * span * 0.5, (t1[1] / l1) * span * 0.5];
  for (let i = 1; i < count; i += 1) {
    const t = i / count;
    const h00 = 2 * t ** 3 - 3 * t ** 2 + 1;
    const h10 = t ** 3 - 2 * t ** 2 + t;
    const h01 = -2 * t ** 3 + 3 * t ** 2;
    const h11 = t ** 3 - t ** 2;
    road.xs[index(i)] = h00 * p0[0] + h10 * m0[0] + h01 * p1[0] + h11 * m1[0];
    road.zs[index(i)] = h00 * p0[1] + h10 * m0[1] + h01 * p1[1] + h11 * m1[1];
  }
}

/**
 * Junctions laid out as an engineer would: where a road only carries on
 * into the next, the two meet in line, with no kink; where roads cross, the
 * main road runs straight through and every side road arrives at a proper
 * angle (72° at the least), not grazing along it.
 */
function shapeJunctions(roads: RoadSegment[]) {
  // Hairpins first: two arms leaving almost the same way are one climb
  // turning back on itself at the junction. They are opened into a round
  // hairpin, leaving the apex at right angles to the way they then go.
  for (const junction of junctions(roads)) {
    const { arms } = junction;
    for (let a = 0; a < arms.length; a += 1)
      for (let b = a + 1; b < arms.length; b += 1) {
        const dot = arms[a].dx * arms[b].dx + arms[a].dz * arms[b].dz;
        if (dot < Math.cos((40 * Math.PI) / 180)) continue;
        // Only a climb turns back on itself; a coast road grazed by a climb
        // is a side road to straighten, below
        if (
          arms[a].road.edge.profile !== 'graded' ||
          arms[b].road.edge.profile !== 'graded'
        )
          continue;
        let bx = arms[a].dx + arms[b].dx;
        let bz = arms[a].dz + arms[b].dz;
        const bl = Math.hypot(bx, bz) || 1;
        bx /= bl;
        bz /= bl;
        // Each leg to its own side of the other, out until they stand a
        // hairpin's width apart
        const lateral = (arm: (typeof arms)[number], distance: number) => {
          const n = arm.road.xs.length;
          const steps = Math.min(
            Math.round(distance / ROAD_STEP),
            Math.floor(n * 0.3),
          );
          const k = arm.atEnd ? n - 1 - steps : steps;
          const k0 = arm.atEnd ? n - 1 : 0;
          return (
            bx * (arm.road.zs[k] - arm.road.zs[k0]) -
            bz * (arm.road.xs[k] - arm.road.xs[k0])
          );
        };
        const side =
          Math.sign(lateral(arms[a], 400) - lateral(arms[b], 400)) || 1;
        let distance = 400;
        for (let d = APPROACH; d <= 400; d += 20)
          if (
            (lateral(arms[a], d) - lateral(arms[b], d)) * side >=
            4 * MIN_RADIUS
          ) {
            distance = d;
            break;
          }
        bendArm(arms[a].road, arms[a].atEnd, [-bz * side, bx * side], distance);
        bendArm(arms[b].road, arms[b].atEnd, [bz * side, -bx * side], distance);
      }
  }
  for (const junction of junctions(roads)) {
    const { arms, main } = junction;
    if (main) {
      const [a, b] = main;
      // In line: both arms leave along the mean of their two ways
      let mx = arms[a].dx - arms[b].dx;
      let mz = arms[a].dz - arms[b].dz;
      const ml = Math.hypot(mx, mz) || 1;
      mx /= ml;
      mz /= ml;
      bendArm(arms[a].road, arms[a].atEnd, [mx, mz]);
      bendArm(arms[b].road, arms[b].atEnd, [-mx, -mz]);
      for (let k = 0; k < arms.length; k += 1) {
        if (k === a || k === b) continue;
        const arm = arms[k];
        // Its angle from the main road's axis, on the side its line goes
        const along = arm.dx * mx + arm.dz * mz;
        const angle = Math.acos(Math.max(-1, Math.min(1, along)));
        const clamped = Math.min(
          Math.PI - MIN_JUNCTION_ANGLE,
          Math.max(MIN_JUNCTION_ANGLE, angle),
        );
        if (Math.abs(clamped - angle) < 1e-3) continue;
        // Out until it stands clear of the main road, not across it
        const { distance, side } = clearance(
          arm.road,
          arm.atEnd,
          offsetFrom([arms[a].road, arms[b].road], mx, mz),
          30,
        );
        const c = Math.cos(clamped);
        const s = Math.sin(clamped) * side;
        bendArm(
          arm.road,
          arm.atEnd,
          [mx * c - mz * s, mz * c + mx * s],
          distance,
        );
      }
    }
  }
  for (const road of roads) {
    road.distances[0] = 0;
    for (let k = 1; k < road.xs.length; k += 1)
      road.distances[k] =
        road.distances[k - 1] +
        Math.hypot(road.xs[k] - road.xs[k - 1], road.zs[k] - road.zs[k - 1]);
    road.length = road.distances[road.distances.length - 1];
    // The bends changed a few lengths: grades held again
    road.ys = limitGrade(road.ys, road.distances, road.edge.maxGrade * PEAK);
  }
}

/**
 * How far out an arm must be reshaped for its line to stand `clear` metres
 * to one side of the line `other` (lateral offsets measured from it, signed
 * by the direction (ax, az)), and which side that is. The search goes on
 * past any stretch where the arm runs alongside or across that line.
 */
function clearance(
  road: RoadSegment,
  atEnd: boolean,
  other: (x: number, z: number) => number,
  clear: number,
) {
  const n = road.xs.length;
  const at = (distance: number) => {
    const steps = Math.min(
      Math.round(distance / ROAD_STEP),
      Math.floor(n * 0.3),
    );
    const k = atEnd ? n - 1 - steps : steps;
    return other(road.xs[k], road.zs[k]);
  };
  // The side the road ends up on, well away from the junction
  const side = Math.sign(at(400)) || 1;
  for (let distance = APPROACH; distance <= 400; distance += 20)
    if (at(distance) * side >= clear) return { distance, side };
  return { distance: 400, side };
}

/**
 * Signed offset of a point from a road's line (positive to the left of
 * (ax, az)), from its nearest sample
 */
function offsetFrom(roadsLine: RoadSegment[], ax: number, az: number) {
  return (x: number, z: number) => {
    let best = Infinity;
    let lateral = 0;
    for (const road of roadsLine)
      for (let k = 0; k + 1 < road.xs.length; k += 1) {
        const d = Math.hypot(road.xs[k] - x, road.zs[k] - z);
        if (d >= best) continue;
        best = d;
        lateral = ax * (z - road.zs[k]) - az * (x - road.xs[k]);
      }
    return lateral;
  };
}

/** The roads as baked: lines and heights read back, distances recomputed */
export function roadsFromBaked(baked: Record<string, number[]>): RoadSegment[] {
  return EDGES.filter((edge) => baked[edge.id]).map((edge) => {
    const flat = baked[edge.id];
    const n = flat.length / 3;
    const xs = new Float32Array(n);
    const zs = new Float32Array(n);
    const ys = new Float32Array(n);
    const distances = new Float32Array(n);
    for (let k = 0; k < n; k += 1) {
      xs[k] = flat[3 * k];
      zs[k] = flat[3 * k + 1];
      ys[k] = flat[3 * k + 2];
      if (k)
        distances[k] =
          distances[k - 1] + Math.hypot(xs[k] - xs[k - 1], zs[k] - zs[k - 1]);
    }
    return { edge, xs, ys, zs, distances, length: distances[n - 1] };
  });
}
