import { centripetal } from '../scene/route-path';
import { PLAN_SCALE, type Relief } from './relief';

/**
 * The island's road network, drawn by hand: junctions, and the roads between
 * them as a few control points each. The heights are not drawn: they come
 * from the relief, smoothed and held to a maximum grade, and the terrain is
 * then cut and filled to meet the road.
 */

export interface RoadNode {
  id: string;
  x: number;
  z: number;
}

export interface RoadEdge {
  id: string;
  from: string;
  to: string;
  /** Control points between the two junctions, m */
  via: [number, number][];
  /** Steepest grade allowed, as a fraction */
  maxGrade: number;
}

export const NODES: RoadNode[] = [
  { id: 'harbour', x: 0, z: 960 },
  { id: 'south-east', x: 1380, z: 800 },
  { id: 'east', x: 1660, z: 20 },
  { id: 'north-east', x: 940, z: -980 },
  { id: 'north', x: 120, z: -1110 },
  { id: 'north-west', x: -940, z: -860 },
  { id: 'west', x: -1340, z: 10 },
  { id: 'south-west', x: -860, z: 800 },
  { id: 'cape', x: -1640, z: 930 },
  { id: 'centre', x: 120, z: 160 },
  { id: 'summit', x: -170, z: -600 },
];

export const EDGES: RoadEdge[] = [
  // The coast, clockwise from the harbour
  {
    id: 'seafront',
    from: 'harbour',
    to: 'south-east',
    via: [
      [480, 1000],
      [960, 930],
    ],
    maxGrade: 0.08,
  },
  {
    id: 'east-coast',
    from: 'south-east',
    to: 'east',
    via: [
      [1600, 560],
      [1700, 280],
    ],
    maxGrade: 0.08,
  },
  {
    id: 'corniche',
    from: 'east',
    to: 'north-east',
    via: [
      [1560, -420],
      [1280, -800],
    ],
    maxGrade: 0.09,
  },
  {
    id: 'north-road',
    from: 'north-east',
    to: 'north',
    via: [[560, -1120]],
    maxGrade: 0.09,
  },
  {
    id: 'north-west-road',
    from: 'north',
    to: 'north-west',
    via: [[-380, -1130]],
    maxGrade: 0.09,
  },
  {
    id: 'west-coast',
    from: 'north-west',
    to: 'west',
    via: [[-1260, -480]],
    maxGrade: 0.08,
  },
  {
    id: 'south-west-coast',
    from: 'west',
    to: 'south-west',
    via: [[-1250, 420]],
    maxGrade: 0.08,
  },
  {
    id: 'bay',
    from: 'south-west',
    to: 'harbour',
    via: [[-440, 930]],
    maxGrade: 0.06,
  },
  // The peninsula, a loop to the cape
  {
    id: 'cape-out',
    from: 'south-west',
    to: 'cape',
    via: [[-1220, 980]],
    maxGrade: 0.07,
  },
  {
    id: 'cape-back',
    from: 'cape',
    to: 'south-west',
    via: [[-1380, 760]],
    maxGrade: 0.07,
  },
  // Inland
  {
    id: 'valley',
    from: 'harbour',
    to: 'centre',
    via: [[80, 560]],
    maxGrade: 0.07,
  },
  {
    id: 'hills',
    from: 'centre',
    to: 'east',
    via: [
      [620, 120],
      [1100, 60],
      [1400, -40],
    ],
    maxGrade: 0.1,
  },
  {
    id: 'west-crossing',
    from: 'centre',
    to: 'west',
    via: [
      [-420, 200],
      [-960, 80],
    ],
    maxGrade: 0.08,
  },
  {
    id: 'col',
    from: 'centre',
    to: 'north-east',
    via: [
      [420, -120],
      [560, -520],
      [700, -760],
    ],
    maxGrade: 0.1,
  },
  // The climb to the Pic: hairpins up its southern face
  {
    id: 'pic',
    from: 'centre',
    to: 'summit',
    via: [
      [140, -60],
      [-380, -110],
      [140, -230],
      [-420, -300],
      [100, -390],
      [-380, -460],
      [-20, -540],
    ],
    maxGrade: 0.11,
  },
];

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

const nodeById = new Map(NODES.map((node) => [node.id, node]));
const scaled = ([x, z]: [number, number]): [number, number] => [
  x * PLAN_SCALE,
  z * PLAN_SCALE,
];

/** The edge's centreline, a centripetal Catmull-Rom spline through its points */
function centreline(edge: RoadEdge): [number, number][] {
  const a = nodeById.get(edge.from)!;
  const b = nodeById.get(edge.to)!;
  const points = [[a.x, a.z], ...edge.via, [b.x, b.z]].map((p) =>
    scaled(p as [number, number]),
  );
  // Phantom ends, mirrored, so the spline reaches the junctions
  const first = points[0];
  const second = points[1];
  const last = points[points.length - 1];
  const before = points[points.length - 2];
  const all: [number, number][] = [
    [2 * first[0] - second[0], 2 * first[1] - second[1]],
    ...points,
    [2 * last[0] - before[0], 2 * last[1] - before[1]],
  ];
  const dense: [number, number][] = [];
  for (let i = 1; i < all.length - 2; i += 1) {
    const span = Math.hypot(
      all[i + 1][0] - all[i][0],
      all[i + 1][1] - all[i][1],
    );
    const steps = Math.max(8, Math.ceil(span / 2));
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

export function buildRoads(relief: Relief): RoadSegment[] {
  const lines = EDGES.map((edge) => {
    const line = resample(centreline(edge), ROAD_STEP);
    const ground = new Float32Array(line.xs.length);
    for (let i = 0; i < ground.length; i += 1)
      ground[i] = Math.max(
        MIN_ROAD_HEIGHT,
        relief.height(line.xs[i], line.zs[i]),
      );
    // ±40 m of smoothing, twice: no bumps a rider would feel as noise
    return { edge, ...line, smoothed: smooth(smooth(ground, 10), 10) };
  });

  // A junction sits where its roads would naturally arrive: the mean of
  // their ends, each first held to its grade with its ends free
  const sums = new Map<string, { sum: number; count: number }>();
  const add = (id: string, height: number) => {
    const entry = sums.get(id) ?? { sum: 0, count: 0 };
    entry.sum += height;
    entry.count += 1;
    sums.set(id, entry);
  };
  for (const line of lines) {
    const free = limitGrade(
      line.smoothed,
      line.distances,
      line.edge.maxGrade,
      false,
    );
    add(line.edge.from, free[0]);
    add(line.edge.to, free[free.length - 1]);
  }
  const heights = new Map(
    [...sums].map(([id, { sum, count }]) => [
      id,
      Math.max(MIN_ROAD_HEIGHT, sum / count),
    ]),
  );

  return lines.map(({ edge, xs, zs, distances, length, smoothed }) => {
    const pinned = Float32Array.from(smoothed);
    pinned[0] = heights.get(edge.from)!;
    pinned[pinned.length - 1] = heights.get(edge.to)!;
    const ys = limitGrade(pinned, distances, edge.maxGrade);
    return { edge, xs, ys, zs, distances, length };
  });
}
