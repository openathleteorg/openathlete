import {
  type PlanRouteDto,
  type PlannedRouteDto,
  type RouteMismatch,
  type RoutePoint,
  type RoutePosition,
  type RouteSurface,
  type SurfaceGroup,
  type Terrain,
} from '@openathlete/shared';

import { calculateDistance } from './activity-parser.utils';
import { elevationGain } from './manual-track-import';

/** Metres climbed per kilometre each terrain stands for */
const TERRAIN_CLIMB: Record<Terrain, { min?: number; max?: number }> = {
  any: {},
  flat: { max: 10 },
  rolling: { min: 10, max: 20 },
  hilly: { min: 20 },
};
/** Metres a gradient is measured over: evens out jumps of the height model */
const GRADE_WINDOW = 100;
/** A loop further off the distance than this is no match, however pretty */
const MAX_DEVIATION = 0.2;
/** Points the service takes to follow a way */
const MAX_FOLLOWED = 50;
/** A followed way further off the length of the real one took other paths */
const MAX_DETOUR = 0.15;

/** The service's surface numbers; what is missing here is `other` */
const SURFACES: Record<number, SurfaceGroup> = {
  0: 'unknown',
  1: 'paved',
  2: 'nature',
  3: 'paved',
  4: 'paved',
  8: 'gravel',
  10: 'gravel',
  11: 'nature',
  12: 'nature',
  14: 'cobble',
  17: 'nature',
};

/** The parts of the service's answer that are read */
export interface OrsFeature {
  geometry: { coordinates: number[][] };
  properties: {
    way_points?: number[];
    extras?: { surface?: { values?: [number, number, number][] } };
  };
}

const groupOf = (value: number): SurfaceGroup => SURFACES[value] ?? 'other';

const round = (value: number, digits: number) => Number(value.toFixed(digits));

/** Metres from the first point to each */
function distances(points: RoutePoint[]): number[] {
  let total = 0;
  return points.map((point, i) => {
    if (i) {
      const [lat, lon] = points[i - 1];
      total += calculateDistance(lat, lon, point[0], point[1]);
    }
    return total;
  });
}

export const routeLength = (points: RoutePoint[]) =>
  distances(points).at(-1) ?? 0;

/** Every point's altitude, or null as soon as one is missing */
function altitudes(points: RoutePoint[]): number[] | null {
  const known = points.flatMap(([, , altitude]) =>
    altitude === null ? [] : [altitude],
  );
  return known.length && known.length === points.length ? known : null;
}

/** Metres climbed, counted like those of an uploaded route */
export function climb(points: RoutePoint[]): number | null {
  const known = altitudes(points);
  return known && elevationGain(known);
}

/** Percent of the steepest climb over 100 m, or null without altitudes */
export function steepestGrade(points: RoutePoint[]): number | null {
  const known = altitudes(points);
  if (!known) return null;
  const at = distances(points);
  const total = at.at(-1)!;
  if (!total) return 0;
  const window = Math.min(GRADE_WINDOW, total);
  /** Altitude at rising positions along the way */
  const reader = () => {
    let i = 0;
    return (position: number) => {
      while (i < at.length - 2 && at[i + 1] < position) i++;
      const step = at[i + 1] - at[i];
      const share = step ? Math.min(1, (position - at[i]) / step) : 0;
      return known[i] + share * (known[i + 1] - known[i]);
    };
  };
  // The steepest window begins or ends on a point of the way
  const starts = at
    .flatMap((position) => [position, position - window])
    .filter((start) => start >= 0 && start <= total - window)
    .concat(0)
    .sort((a, b) => a - b);
  const low = reader();
  const high = reader();
  let most = 0;
  for (const start of starts)
    most = Math.max(most, high(start + window) - low(start));
  return (most / window) * 100;
}

/**
 * Metres down that go with the metres up: start and end say the difference,
 * whatever way the climbs were counted. Null without altitudes.
 */
export function descentOf(
  points: RoutePoint[],
  ascent: number | null,
): number | null {
  const known = altitudes(points);
  if (!known || ascent === null) return null;
  return Math.max(0, Math.round(ascent - (known.at(-1)! - known[0])));
}

/** Points at even distances along a way, for the service to follow it */
export function followPoints(points: RoutePoint[]): RoutePosition[] {
  const at = distances(points);
  const step = at.at(-1)! / (MAX_FOLLOWED - 1);
  let i = 0;
  return Array.from({ length: MAX_FOLLOWED }, (_, n) => {
    while (i < at.length - 2 && at[i + 1] < n * step) i++;
    const [lat, lon] = points[i];
    const [nextLat, nextLon] = points[i + 1];
    const share = Math.min(1, (n * step - at[i]) / (at[i + 1] - at[i] || 1));
    // Across the antimeridian a point is as good as one between
    if (Math.abs(nextLon - lon) > 180) return [lat, lon];
    return [
      round(lat + share * (nextLat - lat), 6),
      round(lon + share * (nextLon - lon), 6),
    ];
  });
}

/** Where a route misses the climbs asked for, and by how much in all */
function compare(
  route: Pick<PlannedRouteDto, 'distance' | 'ascent' | 'grade'>,
  wanted: PlanRouteDto,
) {
  const perKm = TERRAIN_CLIMB[wanted.terrain];
  const km = route.distance / 1000;
  const min = wanted.minAscent ?? (perKm.min && perKm.min * km);
  const max = wanted.maxAscent ?? (perKm.max && perKm.max * km);
  const mismatches: RouteMismatch[] = [];
  let penalty = 0;
  const miss = (
    kind: RouteMismatch['kind'],
    value: number | null,
    limit: number,
    by: number,
  ) => {
    penalty += by;
    mismatches.push({ kind, value, limit });
  };
  const { ascent, grade } = route;
  if (ascent !== null && min !== undefined && ascent < min)
    miss('ascent_low', ascent, min, (min - ascent) / Math.max(min, 50));
  if (ascent !== null && max !== undefined && ascent > max)
    miss('ascent_high', ascent, max, (ascent - max) / Math.max(max, 50));
  if (wanted.maxGrade !== undefined) {
    const limit = wanted.maxGrade;
    if (grade === null) miss('grade_unknown', null, limit, 1);
    else if (grade > limit)
      miss('grade_high', grade, limit, (grade - limit) / limit);
  }
  return { mismatches, penalty };
}

/** A way without its measures */
export type Way = Pick<PlannedRouteDto, 'points' | 'segments' | 'waypoints'>;

/** The service's answer in the app's terms */
export function readWay({ geometry, properties }: OrsFeature): Way {
  const points = geometry.coordinates.map(
    ([lon, lat, altitude]): RoutePoint => [
      round(lat, 6),
      round(lon, 6),
      Number.isFinite(altitude) ? round(altitude, 1) : null,
    ],
  );
  const segments: Way['segments'] = [];
  for (const [from, to, value] of properties.extras?.surface?.values ?? [])
    addSegment(segments, [from, to, groupOf(value)]);
  return { points, segments, waypoints: properties.way_points ?? [] };
}

/** Goes on with the last segment on the same ground */
function addSegment(
  segments: Way['segments'],
  [from, to, group]: Way['segments'][number],
) {
  const last = segments.at(-1);
  if (last?.[2] === group && last[1] === from) last[1] = to;
  else segments.push([from, to, group]);
}

/**
 * Moves the altitudes of a new part to those of the parts around it: a watch
 * and the service's height model are often some metres apart, and the step
 * would count as a climb.
 */
export function levelWith(
  points: RoutePoint[],
  before: number | null | undefined,
  after: number | null | undefined,
): RoutePoint[] {
  const known = altitudes(points);
  if (!known) return points;
  const gap = (target: number | null | undefined, altitude: number) =>
    typeof target === 'number' ? target - altitude : undefined;
  const atEnd = gap(after, known.at(-1)!);
  const first = gap(before, known[0]) ?? atEnd ?? 0;
  const last = atEnd ?? first;
  const at = distances(points);
  const total = at.at(-1) || 1;
  return points.map(([lat, lon], i) => [
    lat,
    lon,
    round(known[i] + first + (last - first) * (at[i] / total), 1),
  ]);
}

/** One way from several, each beginning where the last one ended */
export function joinWays(parts: Way[]): Way {
  const points: RoutePoint[] = [];
  const segments: Way['segments'] = [];
  const waypoints = [0];
  for (const part of parts) {
    const end = points.at(-1);
    const [first] = part.points;
    const meets = end?.[0] === first[0] && end[1] === first[1];
    const offset = meets ? points.length - 1 : points.length;
    // The few metres from a point to the way the service starts on
    if (end && !meets) addSegment(segments, [offset - 1, offset, 'unknown']);
    points.push(...part.points.slice(meets ? 1 : 0));
    const ground: Way['segments'] = part.segments.length
      ? part.segments
      : [[0, part.points.length - 1, 'unknown']];
    for (const [from, to, group] of ground)
      addSegment(segments, [offset + from, offset + to, group]);
    waypoints.push(...part.waypoints.slice(1).map((index) => offset + index));
  }
  return {
    points,
    segments: segments.every(([, , group]) => group === 'unknown')
      ? []
      : segments,
    waypoints,
  };
}

/** What a way is made of, most first */
function surfacesOf({
  points,
  segments,
}: Pick<Way, 'points' | 'segments'>): RouteSurface[] {
  const at = distances(points);
  const distance = at.at(-1) ?? 0;
  const metres: Partial<Record<SurfaceGroup, number>> = {};
  for (const [from, to, group] of segments)
    metres[group] = (metres[group] ?? 0) + (at[to] ?? distance) - at[from];
  return (Object.entries(metres) as [SurfaceGroup, number][])
    .map(([group, length]) => ({
      group,
      share: distance ? round((length / distance) * 100, 1) : 0,
    }))
    .sort((a, b) => b.share - a.share);
}

/** The ground under a way the service followed; empty when it could not */
export function readSurfaces(
  feature: OrsFeature,
  length: number,
): RouteSurface[] {
  const way = readWay(feature);
  if (Math.abs(routeLength(way.points) - length) > MAX_DETOUR * length)
    return [];
  const surfaces = surfacesOf(way);
  return surfaces.every(({ group }) => group === 'unknown') ? [] : surfaces;
}

/** A way as the app shows it, measured against the wishes */
export function measureRoute(
  { points, segments, waypoints }: Way,
  wanted: PlanRouteDto,
) {
  const surfaces = surfacesOf({ points, segments });
  const measured = {
    distance: Math.round(routeLength(points)),
    ascent: climb(points),
    grade: steepestGrade(points),
  };
  const { mismatches, penalty } = compare(measured, wanted);
  const route: PlannedRouteDto = {
    ...measured,
    points,
    descent: climb([...points].reverse()),
    surfaces,
    segments,
    waypoints,
    preferredShare:
      wanted.surfaces.length && surfaces.length
        ? surfaces
            .filter(({ group }) =>
              (wanted.surfaces as SurfaceGroup[]).includes(group),
            )
            .reduce((sum, { share }) => sum + share, 0)
        : null,
    mismatches,
  };
  return { route, penalty };
}

/** The service's answer, measured */
export const readRoute = (feature: OrsFeature, wanted: PlanRouteDto) =>
  measureRoute(readWay(feature), wanted);

/** Best match first: the wishes, then the distance */
export function rankLoops(
  loops: ReturnType<typeof readRoute>[],
  wanted: PlanRouteDto,
): PlannedRouteDto[] {
  const target = wanted.distance!;
  const { surfaces, terrain, minAscent, maxAscent, maxGrade } = wanted;
  const picky =
    surfaces.length > 0 ||
    terrain !== 'any' ||
    [minAscent, maxAscent, maxGrade].some((limit) => limit !== undefined);
  return loops
    .map(({ route, penalty }) => {
      const deviation = Math.abs(route.distance - target) / target;
      const misses =
        route.mismatches.length > 0 || (picky && deviation > MAX_DEVIATION);
      return {
        route,
        misses,
        deviation,
        score: surfaces.length
          ? penalty + 1 - (route.preferredShare ?? 0) / 100
          : penalty + deviation,
      };
    })
    .sort(
      (a, b) =>
        Number(a.misses) - Number(b.misses) ||
        a.score - b.score ||
        a.deviation - b.deviation,
    )
    .map(({ route }) => route);
}
