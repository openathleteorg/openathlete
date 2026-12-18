import { type WorldSegmentVersion, worldSegmentId } from '@openathlete/shared';

import { routeLength } from '../route/route';
import type { BakedRoads } from './baked';
import { placesOf } from './places';
import { type RoadSegment, roadsFromBaked } from './roads';
import { ROUTES, buildRoute } from './routes';
import { type Segment, roadSegments } from './segments';

/**
 * A segment is the same one after a bake when its lines stand within this
 * far of where they stood, m, and its length and gain within these. The
 * climbs are found every 10 m of road: a foot may move a step on a bake
 * that changed nothing there
 */
const SAME_WITHIN_M = 15;
const SAME_LENGTH_SHARE = 0.02;
const SAME_GAIN_M = 3;

/** Where a road is, this far along the way a segment rides it */
function pointOn(road: RoadSegment, reverse: boolean, alongM: number) {
  const at = reverse ? road.length - alongM : alongM;
  let nearest = 0;
  for (let i = 1; i < road.distances.length; i += 1)
    if (
      Math.abs(road.distances[i] - at) < Math.abs(road.distances[nearest] - at)
    )
      nearest = i;
  return [Math.round(road.xs[nearest]), Math.round(road.zs[nearest])];
}

/** A segment as it lies now, at version 1 */
function shapeOf(segment: Segment, road: RoadSegment): WorldSegmentVersion {
  const [x0, z0] = pointOn(road, segment.on.reverse, segment.on.fromM);
  const [x1, z1] = pointOn(road, segment.on.reverse, segment.on.toM);
  return [
    1,
    x0,
    z0,
    x1,
    z1,
    Math.round(segment.lengthM),
    // + 0: never a negative zero
    Math.round(segment.gainM) + 0,
  ];
}

function sameSegment(now: WorldSegmentVersion, before: WorldSegmentVersion) {
  const moved = Math.max(
    Math.hypot(now[1] - before[1], now[2] - before[2]),
    Math.hypot(now[3] - before[3], now[4] - before[4]),
  );
  return (
    moved <= SAME_WITHIN_M &&
    Math.abs(now[5] - before[5]) <=
      Math.max(10, before[5] * SAME_LENGTH_SHARE) &&
    Math.abs(now[6] - before[6]) <= SAME_GAIN_M
  );
}

/**
 * What the server holds of the island (see world-catalogue.generated.ts):
 * the routes' lengths, every segment's length and gain, whichever route
 * rides it, and every segment's version.
 *
 * `before` is what the server held until now. A segment that a bake left
 * where it was keeps its version, and its times; one that moved, grew or
 * climbs otherwise becomes a new version, with a leaderboard of its own:
 * the times ridden on the old one are never compared to the new road. A
 * segment that is gone keeps its entry, so that it comes back as a new
 * version if its road ever does.
 */
export function islandCatalogue(
  baked: BakedRoads,
  before: Record<string, WorldSegmentVersion>,
): {
  routes: Record<string, number>;
  segments: Record<string, [number, number]>;
  versions: Record<string, WorldSegmentVersion>;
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
  const versions: Record<string, WorldSegmentVersion> = {};
  for (const ways of timed.values())
    for (const { segment } of [...ways.f, ...ways.r]) {
      const base = segment.id.replace(/:v\d+$/, '');
      const now = shapeOf(segment, byId.get(segment.on.road)!);
      const known = before[base];
      // The same segment keeps the shape its version began with: small
      // moves, bake after bake, never add up unseen
      const version: WorldSegmentVersion = !known
        ? now
        : sameSegment(now, known)
          ? known
          : [known[0] + 1, now[1], now[2], now[3], now[4], now[5], now[6]];
      versions[base] = version;
      segments[worldSegmentId(base, version[0])] = [now[5], now[6]];
    }
  for (const [base, version] of Object.entries(before))
    versions[base] ??= version;
  return { routes, segments, versions };
}
