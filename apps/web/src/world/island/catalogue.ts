import { routeLength } from '../route/route';
import type { BakedRoads } from './baked';
import { placesOf } from './places';
import { roadsFromBaked } from './roads';
import { ROUTES, buildRoute } from './routes';
import { roadSegments } from './segments';

/**
 * What the server holds of the island (see world-catalogue.generated.ts):
 * the routes' lengths and every segment's length and gain, whichever route
 * rides it
 */
export function islandCatalogue(baked: BakedRoads): {
  routes: Record<string, number>;
  segments: Record<string, [number, number]>;
} {
  const roads = roadsFromBaked(baked.roads);
  const byId = new Map(roads.map((road) => [road.edge.id, road]));
  const timed = roadSegments(roads, placesOf(roads));
  const routes: Record<string, number> = {};
  for (const definition of ROUTES) {
    const route = buildRoute(definition, byId, timed);
    routes[definition.id] = Math.round(routeLength(route));
  }
  const segments: Record<string, [number, number]> = {};
  for (const ways of timed.values())
    for (const { segment } of [...ways.f, ...ways.r])
      segments[segment.id] = [
        Math.round(segment.lengthM),
        // + 0: never a negative zero
        Math.round(segment.gainM) + 0,
      ];
  return { routes, segments };
}
