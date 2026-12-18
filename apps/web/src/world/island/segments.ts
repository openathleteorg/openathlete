import { WORLD_SEGMENT_VERSIONS, worldSegmentId } from '@openathlete/shared';

import type { RoadSegment } from './roads';
import type { RouteDefinition } from './routes';

/**
 * The island's segments: the climbs and the sprints riders race each other
 * on, found once on the roads (the same for everyone, as the roads are
 * baked), each ridden one way. A road ridden the other way has its own.
 * Each route then lists those it rides, where it reaches them.
 *
 * - A climb: a rise of 40 m and more at 3 % and more on average, from the
 *   foot to where the road stops climbing. To a col's top it is that col.
 * - A sprint: 300 m flat and straight, through a village where there is
 *   one, else on a long flat road; never in a route's first 2.5 km.
 */

export type SegmentKind = 'sprint' | 'climb';

export interface Segment {
  /**
   * kind:road:way:n, then :vN once a bake has moved it: the leaderboard's
   * key (see WORLD_SEGMENT_ID)
   */
  id: string;
  kind: SegmentKind;
  /** The place it is named after: the col, the village */
  place: string;
  /** A climb to a col's very top */
  summit: boolean;
  lengthM: number;
  gainM: number;
  /** Average grade, rise over run */
  grade: number;
  /** Where it lies: its road, the way ridden, from and to along that way, m */
  on: { road: string; reverse: boolean; fromM: number; toM: number };
}

/** A segment on a route: where it starts and ends along it, m */
export interface RouteSegment {
  segment: Segment;
  startM: number;
  endM: number;
}

/** Named places: their position on the island and their name */
export interface Place {
  x: number;
  z: number;
  name: string;
  col: boolean;
}

/**
 * The id of a segment as it lies today: its version is the server's (see
 * world-catalogue.generated.ts), so the game and the server name the same
 * leaderboard
 */
const versioned = (base: string) =>
  worldSegmentId(base, WORLD_SEGMENT_VERSIONS[base]?.[0] ?? 1);

/** The profile is read every this many m */
const STEP = 10;
const SPRINT_LENGTH = 300;
/** No sprint before this far into a route, m */
const SPRINT_CLEAR_OF_START = 2500;
/** A route's sprints at least this far apart, m */
const SPRINT_SPACING = 1500;
/**
 * A sprint's lines stand this far from any junction, m: an arch spans
 * the road at each, and must never stand across a crossing
 */
export const SPRINT_CLEAR_OF_JUNCTION = 70;
/** Villages count for a sprint within this far, m */
const VILLAGE_REACH = 600;

interface Way {
  /** Heights every STEP m, smoothed over 50 m */
  heights: number[];
  xs: number[];
  zs: number[];
  length: number;
}

/** A road's line and heights every STEP m, one way */
function way(road: RoadSegment, reverse: boolean): Way {
  const heights: number[] = [];
  const xs: number[] = [];
  const zs: number[] = [];
  let k = 0;
  for (let s = 0; s <= road.length; s += STEP) {
    const d = reverse ? road.length - s : s;
    while (k < road.distances.length - 2 && road.distances[k + 1] < d) k += 1;
    while (k > 0 && road.distances[k] > d) k -= 1;
    const span = road.distances[k + 1] - road.distances[k] || 1;
    const t = Math.min(1, Math.max(0, (d - road.distances[k]) / span));
    heights.push(road.ys[k] + (road.ys[k + 1] - road.ys[k]) * t);
    xs.push(road.xs[k] + (road.xs[k + 1] - road.xs[k]) * t);
    zs.push(road.zs[k] + (road.zs[k + 1] - road.zs[k]) * t);
  }
  // Smoothed: the baked heights step a little sample to sample
  const smooth = heights.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = i - 2; j <= i + 2; j += 1)
      if (j >= 0 && j < heights.length) {
        sum += heights[j];
        n += 1;
      }
    return sum / n;
  });
  return { heights: smooth, xs, zs, length: road.length };
}

function nearest(places: Place[], x: number, z: number) {
  let best: { place: Place; distance: number } | null = null;
  for (const place of places) {
    const distance = Math.hypot(place.x - x, place.z - z);
    if (!best || distance < best.distance) best = { place, distance };
  }
  return best;
}

/** The climbs of a way: [start, end] indices into its samples */
function climbsOf(w: Way): [number, number][] {
  const out: [number, number][] = [];
  const h = w.heights;
  let i = 0;
  while (i < h.length - 1) {
    // The foot: where the road starts to rise
    if (h[i + 1] <= h[i]) {
      i += 1;
      continue;
    }
    const start = i;
    let top = i;
    let j = i;
    // On until it drops 6 m below its best, or levels off for 400 m
    while (j < h.length - 1) {
      j += 1;
      if (h[j] > h[top]) top = j;
      if (h[top] - h[j] > 6 || (j - top) * STEP > 400) break;
    }
    const gain = h[top] - h[start];
    const length = (top - start) * STEP;
    if (gain >= 40 && length >= 500 && gain / length >= 0.03)
      out.push([start, top]);
    i = Math.max(top, i + 1);
  }
  return out;
}

/** Flat, straight stretches of SPRINT_LENGTH: their start indices, best first */
function sprintsOf(w: Way, places: Place[]) {
  const n = SPRINT_LENGTH / STEP;
  const found: { at: number; score: number; place: Place | null }[] = [];
  for (let i = 0; i + n < w.heights.length; i += 2) {
    let low = Infinity;
    let high = -Infinity;
    let arc = 0;
    for (let j = i; j <= i + n; j += 1) {
      low = Math.min(low, w.heights[j]);
      high = Math.max(high, w.heights[j]);
      if (j > i)
        arc += Math.hypot(w.xs[j] - w.xs[j - 1], w.zs[j] - w.zs[j - 1]);
    }
    const chord = Math.hypot(w.xs[i + n] - w.xs[i], w.zs[i + n] - w.zs[i]);
    if (high - low > 5 || chord / arc < 0.985) continue;
    const mid = i + n / 2;
    const near = nearest(
      places.filter((p) => !p.col),
      w.xs[mid],
      w.zs[mid],
    );
    const inVillage = near && near.distance < VILLAGE_REACH ? near.place : null;
    found.push({
      at: i,
      // Through a village first, then the straightest and flattest
      score: (inVillage ? 10 : 0) + chord / arc - (high - low) * 0.05,
      place: inVillage,
    });
  }
  return found.sort((a, b) => b.score - a.score);
}

/** Every road's segments, both ways: road id → way → its segments with their offsets */
/** A way's segments, with where they start and end along it, m */
type WaySegments = { segment: Segment; from: number; to: number }[];

export function roadSegments(
  roads: RoadSegment[],
  places: Place[],
): Map<string, { f: WaySegments; r: WaySegments }> {
  const out = new Map<string, { f: WaySegments; r: WaySegments }>();
  // Where the roads run, to keep the sprints' lines off the junctions
  const lines = roads.map((road) => ({ road, way: way(road, false) }));
  const atJunction = (road: RoadSegment, w: Way, i: number) => {
    const last = w.xs.length - 1;
    // The road's own ends are junctions
    if (Math.min(i, last - i) * STEP < SPRINT_CLEAR_OF_JUNCTION) return true;
    // And wherever another road comes close
    for (const other of lines) {
      if (other.road === road) continue;
      for (let j = 0; j < other.way.xs.length; j += 1)
        if (
          Math.hypot(other.way.xs[j] - w.xs[i], other.way.zs[j] - w.zs[i]) <
          SPRINT_CLEAR_OF_JUNCTION
        )
          return true;
    }
    return false;
  };
  for (const road of roads) {
    const entry: { f: WaySegments; r: WaySegments } = { f: [], r: [] };
    for (const reverse of [false, true]) {
      const w = way(road, reverse);
      const key = reverse ? 'r' : 'f';
      const list = entry[key];
      climbsOf(w).forEach(([start, top], n) => {
        const end = nearest(places, w.xs[top], w.zs[top]);
        const summit = !!end && end.place.col && end.distance < 150;
        const named =
          summit && end
            ? end.place
            : nearest(places, w.xs[top], w.zs[top])!.place;
        list.push({
          segment: {
            id: versioned(`climb:${road.edge.id}:${key}:${n}`),
            kind: 'climb',
            place: named.name,
            summit,
            lengthM: (top - start) * STEP,
            gainM: Math.round(w.heights[top] - w.heights[start]),
            grade: (w.heights[top] - w.heights[start]) / ((top - start) * STEP),
            on: {
              road: road.edge.id,
              reverse,
              fromM: start * STEP,
              toM: top * STEP,
            },
          },
          from: start * STEP,
          to: top * STEP,
        });
      });
      // One sprint per way; two on a long road, far apart
      const chosen: number[] = [];
      for (const candidate of sprintsOf(w, places)) {
        if (chosen.length >= (w.length > 4000 ? 2 : 1)) break;
        if (chosen.some((at) => Math.abs(at - candidate.at) * STEP < 2000))
          continue;
        // Neither line at a junction: an arch stands on each
        if (
          atJunction(road, w, candidate.at) ||
          atJunction(road, w, candidate.at + SPRINT_LENGTH / STEP)
        )
          continue;
        // Not on a climb
        const from = candidate.at * STEP;
        if (list.some((s) => from < s.to && from + SPRINT_LENGTH > s.from))
          continue;
        chosen.push(candidate.at);
        const mid = candidate.at + SPRINT_LENGTH / STEP / 2;
        const place =
          candidate.place ??
          nearest(
            places.filter((p) => !p.col),
            w.xs[mid],
            w.zs[mid],
          )?.place;
        if (!place) continue;
        list.push({
          segment: {
            id: versioned(`sprint:${road.edge.id}:${key}:${chosen.length - 1}`),
            kind: 'sprint',
            place: place.name,
            summit: false,
            lengthM: SPRINT_LENGTH,
            gainM: Math.round(
              w.heights[candidate.at + SPRINT_LENGTH / STEP] -
                w.heights[candidate.at],
            ),
            grade: 0,
            on: {
              road: road.edge.id,
              reverse,
              fromM: from,
              toM: from + SPRINT_LENGTH,
            },
          },
          from,
          to: from + SPRINT_LENGTH,
        });
      }
    }
    out.set(road.edge.id, entry);
  }
  return out;
}

/** The segments a route rides, in order, where it reaches each */
export function routeSegments(
  definition: RouteDefinition,
  roadsById: Map<string, RoadSegment>,
  segments: ReturnType<typeof roadSegments>,
): RouteSegment[] {
  const out: RouteSegment[] = [];
  let travelled = 0;
  for (const leg of definition.legs) {
    const reverse = leg.endsWith('!');
    const id = reverse ? leg.slice(0, -1) : leg;
    const road = roadsById.get(id);
    if (!road) continue;
    for (const { segment, from, to } of segments.get(id)?.[
      reverse ? 'r' : 'f'
    ] ?? []) {
      const startM = travelled + from;
      if (segment.kind === 'sprint' && startM < SPRINT_CLEAR_OF_START) continue;
      out.push({ segment, startM, endM: travelled + to });
    }
    travelled += road.length;
  }
  // Sprints well apart: two in a kilometre are one too many. And one
  // sprint to a village: two of the same name on a route read as one
  const kept: RouteSegment[] = [];
  for (const placed of out.sort((a, b) => a.startM - b.startM)) {
    if (placed.segment.kind === 'sprint') {
      const last = [...kept].reverse().find((k) => k.segment.kind === 'sprint');
      if (last && placed.startM - last.endM < SPRINT_SPACING) continue;
      const namesake = kept.some(
        (k) =>
          k.segment.kind === 'sprint' &&
          k.segment.place === placed.segment.place &&
          k.segment.id !== placed.segment.id,
      );
      if (namesake) continue;
    }
    kept.push(placed);
  }
  return kept;
}

/** Where a line across the road stands: its foot and the road's heading */
export interface RoadMark {
  x: number;
  y: number;
  z: number;
  /** Rotation about y, so that +z runs along the road */
  rotation: number;
}

/** A point along a road, its height and heading */
function markAt(road: RoadSegment, d: number): RoadMark {
  let k = 0;
  while (k < road.distances.length - 2 && road.distances[k + 1] < d) k += 1;
  const span = road.distances[k + 1] - road.distances[k] || 1;
  const t = Math.min(1, Math.max(0, (d - road.distances[k]) / span));
  const dx = road.xs[k + 1] - road.xs[k];
  const dz = road.zs[k + 1] - road.zs[k];
  return {
    x: road.xs[k] + dx * t,
    y: road.ys[k] + (road.ys[k + 1] - road.ys[k]) * t,
    z: road.zs[k] + dz * t,
    rotation: Math.atan2(dx, dz),
  };
}

/**
 * The lines of the sprints the routes ride: an arch where each starts and
 * where it ends, as on a race. A stretch sprinted both ways shares them;
 * two lines closer than 30 m are one
 */
export function sprintMarks(
  roads: RoadSegment[],
  routes: { segments: RouteSegment[] }[],
): RoadMark[] {
  const byId = new Map(roads.map((road) => [road.edge.id, road]));
  const seen = new Set<string>();
  const marks: RoadMark[] = [];
  for (const route of routes)
    for (const { segment } of route.segments) {
      if (segment.kind !== 'sprint' || seen.has(segment.id)) continue;
      seen.add(segment.id);
      const road = byId.get(segment.on.road);
      if (!road) continue;
      for (const along of [segment.on.fromM, segment.on.toM]) {
        const mark = markAt(
          road,
          segment.on.reverse ? road.length - along : along,
        );
        if (marks.some((m) => Math.hypot(m.x - mark.x, m.z - mark.z) < 30))
          continue;
        marks.push(mark);
      }
    }
  return marks;
}
