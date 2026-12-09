import { type Route, wrapDistance } from '../route/route';

/**
 * Where the island lies on the Earth, for the rides' tracks: in the open
 * Mediterranean, between the Balearics and Sardinia (39.6° N, 5.9° E),
 * where the nearest land is over a hundred kilometres off. A ride's track
 * is drawn on the sea there, on any map, at its true size: a metre on the
 * island is a metre on the map.
 */
export const ISLAND_ORIGIN = { latitude: 39.6, longitude: 5.9 };

/** Mean Earth radius, m (IUGG) */
const EARTH_RADIUS = 6371008.8;

/** A point of the island (x east, z south, m) as latitude and longitude */
export function islandToLatLon(x: number, z: number) {
  const lat0 = (ISLAND_ORIGIN.latitude * Math.PI) / 180;
  return {
    latitude: ISLAND_ORIGIN.latitude - (z / EARTH_RADIUS) * (180 / Math.PI),
    longitude:
      ISLAND_ORIGIN.longitude +
      (x / (EARTH_RADIUS * Math.cos(lat0))) * (180 / Math.PI),
  };
}

/** A route that knows its line on the island */
export type PlacedRoute = Route & {
  xs?: ArrayLike<number>;
  zs?: ArrayLike<number>;
};

/** Where a route is at a distance along it: x, z on the island; null without a line */
export function placeOnRoute(
  route: PlacedRoute,
  distanceM: number,
): [number, number] | null {
  if (!route.xs || !route.zs) return null;
  const { points } = route;
  const d = wrapDistance(route, distanceM);
  let low = 0;
  let high = points.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (points[mid].distanceM <= d) low = mid;
    else high = mid;
  }
  const a = points[low];
  const b = points[high];
  const t =
    b.distanceM > a.distanceM
      ? (d - a.distanceM) / (b.distanceM - a.distanceM)
      : 0;
  return [
    route.xs[low] + (route.xs[high] - route.xs[low]) * t,
    route.zs[low] + (route.zs[high] - route.zs[low]) * t,
  ];
}
