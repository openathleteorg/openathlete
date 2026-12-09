import type { Route } from '../route/route';
import { type PlanRoute, ROUTES } from './plan';
import type { RoadSegment } from './roads';
import {
  type RouteSegment,
  type roadSegments,
  routeSegments,
} from './segments';

/**
 * The routes a rider picks in the hub: chains of roads, from the short flat
 * loop of the harbour to the climb of the Pic. Each is a 1D route for the
 * physics, and a line on the island for the camera.
 */

export { ROUTES };
export type RouteDefinition = PlanRoute;

export interface IslandRoute extends Route {
  definition: RouteDefinition;
  /** The line on the island, a sample per point of the profile */
  xs: Float32Array;
  zs: Float32Array;
  ascentM: number;
  maxGrade: number;
  /** Indices of the points where one leg hands over to the next: junctions */
  joints: number[];
  /** The climbs and sprints it rides, in order (see segments.ts) */
  segments: RouteSegment[];
}

/** The legs, joined end to end, as one route */
export function buildRoute(
  definition: RouteDefinition,
  segments: Map<string, RoadSegment>,
  /** The roads' climbs and sprints; none by default */
  timed?: ReturnType<typeof roadSegments>,
): IslandRoute {
  const xs: number[] = [];
  const zs: number[] = [];
  const points: Route['points'] = [];
  let travelled = 0;
  let position: string | null = null;
  const joints: number[] = [];
  for (const leg of definition.legs) {
    if (points.length) joints.push(points.length - 1);
    const reverse = leg.endsWith('!');
    const id = reverse ? leg.slice(0, -1) : leg;
    const segment = segments.get(id);
    if (!segment) throw new Error(`Unknown road ${id}`);
    const start = reverse ? segment.edge.to : segment.edge.from;
    if (position !== null && position !== start)
      throw new Error(`${definition.id}: ${id} does not start at ${position}`);
    position = reverse ? segment.edge.from : segment.edge.to;
    const count = segment.xs.length;
    // The first sample of a leg is the last of the previous one
    for (let k = points.length ? 1 : 0; k < count; k += 1) {
      const i = reverse ? count - 1 - k : k;
      const along = reverse
        ? segment.length - segment.distances[i]
        : segment.distances[i];
      xs.push(segment.xs[i]);
      zs.push(segment.zs[i]);
      points.push({ distanceM: travelled + along, elevationM: segment.ys[i] });
    }
    travelled += segment.length;
  }
  const first = definition.legs[0];
  const firstSegment = segments.get(first.replace('!', ''))!;
  const origin = first.endsWith('!')
    ? firstSegment.edge.to
    : firstSegment.edge.from;
  let ascentM = 0;
  let maxGrade = 0;
  // Grade over 100 m, as a rider feels it, not sample to sample
  let back = 0;
  for (let i = 1; i < points.length; i += 1) {
    ascentM += Math.max(0, points[i].elevationM - points[i - 1].elevationM);
    while (points[i].distanceM - points[back + 1].distanceM >= 100) back += 1;
    const run = points[i].distanceM - points[back].distanceM;
    if (run >= 90)
      maxGrade = Math.max(
        maxGrade,
        (points[i].elevationM - points[back].elevationM) / run,
      );
  }
  return {
    id: definition.id,
    name: definition.id,
    loop: position === origin,
    points,
    definition,
    xs: Float32Array.from(xs),
    zs: Float32Array.from(zs),
    ascentM,
    maxGrade,
    joints,
    segments: timed ? routeSegments(definition, segments, timed) : [],
  };
}
