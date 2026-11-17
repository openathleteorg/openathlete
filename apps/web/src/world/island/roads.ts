import { centripetal } from '../scene/route-path';
import {
  EDGES,
  NODES,
  type PlanEdge,
  type Point,
  type Serpentine,
} from './plan';
import type { Relief } from './relief';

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
    const line = resample(centreline(edge, relief, nodes, heightOf), ROAD_STEP);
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

  const byId = new Map(terrainLines.map((line) => [line.edge.id, line]));
  const lines = EDGES.map(
    (edge) => byId.get(edge.id) ?? lineOf(edge, (id) => heights.get(id)!),
  );

  return lines.map(({ edge, xs, zs, distances, length, smoothed }) => {
    const h0 = heights.get(edge.from)!;
    const h1 = heights.get(edge.to)!;
    let ys: Float32Array;
    if (edge.profile === 'graded') {
      // An even climb, easing in and out over its first and last 300 m
      ys = new Float32Array(xs.length);
      const ramp = Math.min(0.2, 300 / length);
      for (let i = 0; i < ys.length; i += 1) {
        const t = distances[i] / length;
        const eased =
          t < ramp
            ? (t * t) / (2 * ramp * (1 - ramp))
            : t > 1 - ramp
              ? 1 - ((1 - t) * (1 - t)) / (2 * ramp * (1 - ramp))
              : (t - ramp / 2) / (1 - ramp);
        ys[i] = h0 + (h1 - h0) * eased;
      }
    } else {
      ys = Float32Array.from(smoothed);
      ys[0] = h0;
      ys[ys.length - 1] = h1;
    }
    return {
      edge,
      xs,
      ys: limitGrade(ys, distances, edge.maxGrade),
      zs,
      distances,
      length,
    };
  });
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
