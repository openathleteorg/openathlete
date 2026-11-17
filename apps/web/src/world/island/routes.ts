import type { Route } from '../route/route';
import { EDGES, NODES, type RoadSegment } from './roads';

/**
 * The routes a rider picks in the hub: chains of roads, from the short flat
 * loop of the harbour to the climb of the Pic. Each is a 1D route for the
 * physics, and a line on the island for the camera.
 */

export interface RouteLeg {
  edge: string;
  /** Ridden from its end to its start */
  reverse?: boolean;
}

export interface RouteDefinition {
  id: string;
  /** Paraglide key of its name */
  nameKey: string;
  legs: RouteLeg[];
}

const leg = (edge: string, reverse = false): RouteLeg => ({ edge, reverse });

export const ROUTES: RouteDefinition[] = [
  {
    id: 'harbour-loop',
    nameKey: 'world_route_harbour_loop',
    legs: [
      leg('valley'),
      leg('west-crossing'),
      leg('south-west-coast'),
      leg('bay'),
    ],
  },
  {
    id: 'cape',
    nameKey: 'world_route_cape',
    legs: [leg('bay', true), leg('cape-out'), leg('cape-back'), leg('bay')],
  },
  {
    id: 'hills',
    nameKey: 'world_route_hills',
    legs: [
      leg('seafront'),
      leg('east-coast'),
      leg('hills', true),
      leg('valley', true),
    ],
  },
  {
    id: 'island-tour',
    nameKey: 'world_route_island_tour',
    legs: [
      leg('seafront'),
      leg('east-coast'),
      leg('corniche'),
      leg('north-road'),
      leg('north-west-road'),
      leg('west-coast'),
      leg('south-west-coast'),
      leg('bay'),
    ],
  },
  {
    id: 'col',
    nameKey: 'world_route_col',
    legs: [
      leg('valley'),
      leg('col'),
      leg('corniche', true),
      leg('east-coast', true),
      leg('seafront', true),
    ],
  },
  {
    id: 'pic',
    nameKey: 'world_route_pic',
    legs: [leg('valley'), leg('pic'), leg('pic', true), leg('valley', true)],
  },
  {
    id: 'grand-tour',
    nameKey: 'world_route_grand_tour',
    legs: [
      leg('seafront'),
      leg('east-coast'),
      leg('corniche'),
      leg('north-road'),
      leg('north-west-road'),
      leg('west-coast'),
      leg('west-crossing', true),
      leg('pic'),
      leg('pic', true),
      leg('valley', true),
    ],
  },
];

export interface IslandRoute extends Route {
  definition: RouteDefinition;
  /** The line on the island, a sample per point of the profile */
  xs: Float32Array;
  zs: Float32Array;
  ascentM: number;
  maxGrade: number;
}

/** The legs, joined end to end, as one route */
export function buildRoute(
  definition: RouteDefinition,
  segments: Map<string, RoadSegment>,
): IslandRoute {
  const xs: number[] = [];
  const zs: number[] = [];
  const points: Route['points'] = [];
  let travelled = 0;
  let position: string | null = null;
  for (const { edge: id, reverse } of definition.legs) {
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
  const firstSegment = segments.get(first.edge)!;
  const origin = first.reverse ? firstSegment.edge.to : firstSegment.edge.from;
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
  };
}

export const nodeIds = new Set(NODES.map((node) => node.id));
export const edgeIds = new Set(EDGES.map((edge) => edge.id));
