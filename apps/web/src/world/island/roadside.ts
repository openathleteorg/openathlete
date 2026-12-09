import { rng } from '../scene/random';
import type { Ground, Pad } from './ground';
import type { Land } from './land';
import { NODES, type PlanNode } from './plan';
import { ROAD_HALF_WIDTH, type RoadSegment } from './roads';
import type { Placement, WallLine } from './scatter';
import type { Crossing } from './streams';
import { VILLAGES } from './villages';

/**
 * The roadside, where a rider's eye spends the ride: what makes a road
 * look built and used. Power lines on wooden poles along the lowland
 * roads; white direction signs at the junctions, naming the villages and
 * the cols with their distances; chevrons on the outside of every hairpin,
 * a stone trough on the inside of some; the gradient warning at the foot
 * of each climb; viewpoints with a bench where the land falls away;
 * retaining walls where the mountain roads are cut into the slope;
 * guardrails above the coast's drops.
 */

/** What the island's places are called on its signs */
export const PLACE_NAMES: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(VILLAGES).map(([id, v]) => [id, v.name]),
  ),
  'col-ouest': "Col de l'Ouest",
  'col-pic': 'Col du Pic',
  'col-est': "Col de l'Est",
  lighthouse: 'Le Phare',
  'col-croix': 'Col de la Croix',
};

export interface Signpost {
  x: number;
  y: number;
  z: number;
  rotation: number;
  lines: { name: string; km: number; side: 'left' | 'right' }[];
}

export interface GradientMark {
  x: number;
  y: number;
  z: number;
  rotation: number;
  percent: number;
}

export interface Roadside {
  /** Poles, chevrons, troughs, viewpoints, benches */
  props: Placement[];
  /** Each power line's poles, feet on the ground */
  lines: [number, number, number][][];
  signposts: Signpost[];
  gradients: GradientMark[];
  /** Retaining walls along the cuts, their foot at the road's edge */
  retaining: WallLine[];
  guardrails: [number, number, number][][];
  pads: Pad[];
}

/** Turn that points a model's front (+z) along (fx, fz) */
const facing = (fx: number, fz: number) => Math.atan2(fx, fz);

/** A road's unit heading at sample k */
function heading(road: RoadSegment, k: number, span = 1): [number, number] {
  const a = Math.max(0, k - span);
  const b = Math.min(road.xs.length - 1, k + span);
  const dx = road.xs[b] - road.xs[a];
  const dz = road.zs[b] - road.zs[a];
  const l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}

/** Breaks a run of points into stretches wherever `keep` says no */
function runs<T>(
  count: number,
  keep: (k: number) => T | null,
  minimum: number,
): T[][] {
  const out: T[][] = [];
  let run: T[] = [];
  for (let k = 0; k < count; k += 1) {
    const point = keep(k);
    if (point) run.push(point);
    else {
      if (run.length >= minimum) out.push(run);
      run = [];
    }
  }
  if (run.length >= minimum) out.push(run);
  return out;
}

export function planRoadside(
  ground: Ground,
  land: Land,
  roads: RoadSegment[],
  crossings: Crossing[],
  nodeAt: (node: PlanNode) => [number, number],
  seed: number,
): Roadside {
  const out: Roadside = {
    props: [],
    lines: [],
    signposts: [],
    gradients: [],
    retaining: [],
    guardrails: [],
    pads: [],
  };
  const random = rng(seed + 91);
  const nearCrossing = (x: number, z: number, reach: number) =>
    crossings.some((c) => Math.hypot(c.x - x, c.z - z) < c.span / 2 + reach);
  const otherRoad = (x: number, z: number, own: number) =>
    ground.roadDistance(x, z) < own - 0.5;

  for (const road of roads) {
    const n = road.xs.length;
    const graded = road.edge.profile === 'graded';
    const roll = random();

    // Power lines: most lowland roads have one, on one side
    if (!graded && roll < 0.7 && road.length > 400) {
      const side = random() < 0.5 ? 1 : -1;
      const offset = ROAD_HALF_WIDTH + 3.4;
      const every = 11; // samples, about 44 m
      const feet = runs(
        Math.floor(n / every),
        (i) => {
          const k = i * every;
          const [tx, tz] = heading(road, k);
          const x = road.xs[k] - tz * side * offset;
          const z = road.zs[k] + tx * side * offset;
          // Clear of the plane trees lining the approaches (scatterAvenues):
          // the wires would run through their crowns
          if (land.villageReach(x, z) < 2.7) return null;
          if (nearCrossing(x, z, 10)) return null;
          if (otherRoad(x, z, offset)) return null;
          if (ground.macro(x, z) < 1.5 || land.slope(x, z) > 0.45) return null;
          // Not through a wood: the wires would cross the crowns
          if (land.cover(x, z).wood > 0.35) return null;
          const stream = ground.nearestStream(x, z);
          if (stream && stream.distance < stream.width / 2 + 4) return null;
          return [x, ground.height(x, z), z] as [number, number, number];
        },
        3,
      );
      for (const line of feet) out.lines.push(line);
    }

    // Delineator posts along both edges, every 50 m, out of the villages
    // and clear of the junctions
    for (let k = 6; k + 6 < n; k += 12)
      for (const side of [1, -1]) {
        if (road.distances[k] < 25 || road.length - road.distances[k] < 25)
          continue;
        const [tx, tz] = heading(road, k);
        const offset = ROAD_HALF_WIDTH + 1.5;
        const x = road.xs[k] - tz * side * offset;
        const z = road.zs[k] + tx * side * offset;
        if (land.villageReach(x, z) < 1.05) continue;
        if (otherRoad(x, z, offset) || nearCrossing(x, z, 2)) continue;
        out.props.push({
          model: 'Delineator',
          x,
          y: ground.height(x, z),
          z,
          // Its reflectors along the road
          rotation: Math.atan2(-tz, tx),
          scale: 1,
        });
      }

    // Retaining walls where a mountain road is cut into the slope, and
    // guardrails where a coastal road runs above a drop
    for (const side of [1, -1]) {
      const wall = runs(
        Math.floor(n / 2),
        (i) => {
          const k = i * 2;
          const [tx, tz] = heading(road, k);
          const nx = -tz * side;
          const nz = tx * side;
          const above =
            ground.height(road.xs[k] + nx * 13, road.zs[k] + nz * 13) -
            road.ys[k];
          if (!graded || above < 3.5) return null;
          const x = road.xs[k] + nx * (ROAD_HALF_WIDTH + 1.5);
          const z = road.zs[k] + nz * (ROAD_HALF_WIDTH + 1.5);
          if (otherRoad(x, z, ROAD_HALF_WIDTH + 1.5)) return null;
          return [x, road.ys[k] - 0.05, z] as [number, number, number];
        },
        4,
      );
      out.retaining.push(...wall);
      const rail = runs(
        Math.floor(n / 2),
        (i) => {
          const k = i * 2;
          const [tx, tz] = heading(road, k);
          const nx = -tz * side;
          const nz = tx * side;
          const below =
            road.ys[k] -
            ground.height(road.xs[k] + nx * 11, road.zs[k] + nz * 11);
          if (graded || below < 3) return null;
          const x = road.xs[k] + nx * (ROAD_HALF_WIDTH + 1.1);
          const z = road.zs[k] + nz * (ROAD_HALF_WIDTH + 1.1);
          if (otherRoad(x, z, ROAD_HALF_WIDTH + 1.1)) return null;
          if (land.villageReach(x, z) < 1) return null;
          return [x, road.ys[k], z] as [number, number, number];
        },
        4,
      );
      // The beam goes on the left of the line's way: reverse it on the right
      for (const line of rail)
        out.guardrails.push(side > 0 ? line : [...line].reverse());
    }

    // Hairpins: chevrons on the outside, now and then a trough inside
    if (graded) {
      let last = -Infinity;
      for (let k = 8; k + 8 < n; k += 1) {
        if (road.distances[k] - last < 60) continue;
        const [ax, az] = heading(road, k - 7, 1);
        const [bx, bz] = heading(road, k + 7, 1);
        const turn = Math.acos(Math.max(-1, Math.min(1, ax * bx + az * bz)));
        if (turn < 2) continue;
        // The apex: where the bend is tightest
        let apex = k;
        let tightest = 0;
        for (let j = k - 4; j <= k + 4; j += 1) {
          const [cx, cz] = heading(road, j - 3, 1);
          const [dx, dz] = heading(road, j + 3, 1);
          const t = Math.acos(Math.max(-1, Math.min(1, cx * dx + cz * dz)));
          if (t > tightest) {
            tightest = t;
            apex = j;
          }
        }
        last = road.distances[apex];
        // Right turn for the way up when the cross product is positive
        const right = ax * bz - az * bx > 0;
        const [tx, tz] = heading(road, apex, 2);
        // Outside of the bend: away from its centre
        const out1 = right ? 1 : -1;
        const ox = tz * out1;
        const oz = -tx * out1;
        const offset = ROAD_HALF_WIDTH + 2.2;
        for (const way of [1, -1]) {
          // One panel for each way through, facing the riders coming
          const along = way * 2.5;
          const x = road.xs[apex] + ox * offset + tx * along;
          const z = road.zs[apex] + oz * offset + tz * along;
          const [vx, vz] = way > 0 ? [ax, az] : [-bx, -bz];
          // Turning right one way is turning left the other
          const turnsRight = way > 0 ? right : !right;
          out.props.push({
            model: turnsRight ? 'Chevrons' : 'ChevronsLeft',
            x,
            y: ground.height(x, z),
            z,
            rotation: facing(-vx, -vz),
            scale: 1,
          });
        }
        if (random() < 0.3) {
          const x = road.xs[apex] - ox * (ROAD_HALF_WIDTH + 3.2);
          const z = road.zs[apex] - oz * (ROAD_HALF_WIDTH + 3.2);
          if (!otherRoad(x, z, ROAD_HALF_WIDTH + 3.2) && land.slope(x, z) < 0.5)
            out.props.push({
              model: 'Trough',
              x,
              y: ground.height(x, z),
              z,
              // Its long side along the road, the spout away from it
              rotation: Math.atan2(-tz, tx),
              scale: 1,
            });
        }
      }
    }

    // The gradient at the foot of a climb, for the riders starting up it
    if (graded && road.length > 1500) {
      const up = road.ys[n - 1] > road.ys[0] ? 1 : -1;
      const foot = up > 0 ? 10 : n - 11;
      const span = Math.min(n - 1, 500);
      const k2 =
        up > 0 ? Math.min(n - 1, foot + span) : Math.max(0, foot - span);
      const rise = Math.abs(road.ys[k2] - road.ys[foot]);
      const run = Math.abs(road.distances[k2] - road.distances[foot]);
      const [tx, tz] = heading(road, foot, 2);
      const vx = tx * up;
      const vz = tz * up;
      // On the right of the way up
      const x = road.xs[foot] - vz * (ROAD_HALF_WIDTH + 2.4);
      const z = road.zs[foot] + vx * (ROAD_HALF_WIDTH + 2.4);
      out.gradients.push({
        x,
        y: ground.height(x, z),
        z,
        rotation: facing(-vx, -vz),
        percent: Math.round((rise / Math.max(1, run)) * 100),
      });
    }

    // Viewpoints where the land drops away, now and then
    let lastView = -Infinity;
    for (let k = 20; k + 20 < n; k += 10) {
      if (road.distances[k] - lastView < 3200) continue;
      for (const side of [1, -1]) {
        const [tx, tz] = heading(road, k, 3);
        const nx = -tz * side;
        const nz = tx * side;
        const drop =
          road.ys[k] -
          ground.height(road.xs[k] + nx * 60, road.zs[k] + nz * 60);
        if (drop < 30) continue;
        const x = road.xs[k] + nx * (ROAD_HALF_WIDTH + 7.5);
        const z = road.zs[k] + nz * (ROAD_HALF_WIDTH + 7.5);
        if (otherRoad(x, z, ROAD_HALF_WIDTH + 7.5)) continue;
        if (land.villageReach(x, z) < 1.2) continue;
        const y = road.ys[k] + 0.05;
        // On firm ground: not over a stream's banks, its base on the land
        const stream = ground.nearestStream(x, z);
        if (stream && stream.distance < stream.width / 2 + 14) continue;
        if (y - ground.height(x, z) > 1.2) continue;
        lastView = road.distances[k];
        out.props.push({
          model: 'Belvedere',
          x,
          y,
          z,
          rotation: facing(nx, nz),
          scale: 1,
        });
        out.pads.push({
          x,
          z,
          dx: tx,
          dz: tz,
          halfWidth: 6,
          halfDepth: 5.5,
          y: y - 0.05,
          bank: 5,
        });
        break;
      }
    }
  }

  // Direction signs at the junctions: on the right before each one, the
  // other roads' destinations with their distances
  for (const node of NODES) {
    const touching = roads.filter(
      (r) => r.edge.from === node.id || r.edge.to === node.id,
    );
    if (touching.length < 3) continue;
    const [jx, jz] = nodeAt(node);
    for (const road of touching) {
      const atEnd = road.edge.to === node.id;
      const n = road.xs.length;
      // 24 m before the junction, riding towards it
      const k = atEnd ? Math.max(0, n - 7) : Math.min(n - 1, 6);
      const [hx, hz] = heading(road, k, 2);
      const vx = atEnd ? hx : -hx;
      const vz = atEnd ? hz : -hz;
      const x = road.xs[k] - vz * (ROAD_HALF_WIDTH + 2.6);
      const z = road.zs[k] + vx * (ROAD_HALF_WIDTH + 2.6);
      if (otherRoad(x, z, ROAD_HALF_WIDTH + 2.6)) continue;
      const lines: Signpost['lines'] = [];
      for (const other of touching) {
        if (other === road) continue;
        const far = other.edge.to === node.id ? other.edge.from : other.edge.to;
        const name = PLACE_NAMES[far];
        if (!name) continue;
        // Which way the other road leaves, seen riding in
        const leaving = other.edge.from === node.id;
        const m = other.xs.length;
        const j = leaving ? Math.min(m - 1, 8) : Math.max(0, m - 9);
        const ox = other.xs[j] - jx;
        const oz = other.zs[j] - jz;
        const side = vx * oz - vz * ox > 0 ? 'right' : 'left';
        lines.push({
          name,
          km: Math.round(other.length / 100) / 10,
          side,
        });
      }
      if (!lines.length) continue;
      out.signposts.push({
        x,
        y: ground.height(x, z),
        z,
        rotation: facing(-vx, -vz),
        lines: lines.slice(0, 3),
      });
    }
  }
  return out;
}
