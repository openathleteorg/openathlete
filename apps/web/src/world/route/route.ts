/**
 * A route is a closed or open line along which riders move: the simulation
 * is one-dimensional (distance along the route), the 3D world is drawn
 * around it. The profile gives the elevation, and the grade from it.
 */
export interface RoutePoint {
  /** m from the start */
  distanceM: number;
  /** m above sea level */
  elevationM: number;
}

export interface Route {
  id: string;
  name: string;
  loop: boolean;
  points: RoutePoint[];
}

export const routeLength = (route: Route) =>
  route.points[route.points.length - 1]?.distanceM ?? 0;

/** Distance folded into the route: a loop starts again, a line stops */
export function wrapDistance(route: Route, distanceM: number): number {
  const length = routeLength(route);
  if (length <= 0) return 0;
  if (!route.loop) return Math.min(Math.max(distanceM, 0), length);
  return ((distanceM % length) + length) % length;
}

function segmentAt(route: Route, distanceM: number): number {
  const points = route.points;
  let low = 0;
  let high = points.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (points[mid].distanceM <= distanceM) low = mid;
    else high = mid - 1;
  }
  return Math.max(0, low);
}

export function elevationAt(route: Route, distanceM: number): number {
  const d = wrapDistance(route, distanceM);
  const i = segmentAt(route, d);
  const a = route.points[i];
  const b = route.points[i + 1] ?? a;
  const span = b.distanceM - a.distanceM;
  const t = span > 0 ? (d - a.distanceM) / span : 0;
  return a.elevationM + (b.elevationM - a.elevationM) * t;
}

/**
 * Grade as rise over run, over a window centred on the rider: the slope of
 * a single short segment would jump at every vertex of the profile.
 */
export function gradeAt(route: Route, distanceM: number, windowM = 20): number {
  const half = windowM / 2;
  const rise =
    elevationAt(route, distanceM + half) - elevationAt(route, distanceM - half);
  return rise / windowM;
}

/**
 * The first test loop, until the world generator draws real ones: 8 km,
 * rolling flat, then 1.2 km at about 5 % and the descent back.
 */
export function prototypeLoop(): Route {
  const points: RoutePoint[] = [];
  const length = 8000;
  for (let d = 0; d <= length; d += 50) {
    const rolling = 4 * Math.sin((d / length) * Math.PI * 6);
    const climb =
      d < 3000
        ? 0
        : d < 4200
          ? ((d - 3000) / 1200) * 60
          : d < 5600
            ? 60 * (1 - (d - 4200) / 1400)
            : 0;
    points.push({ distanceM: d, elevationM: 120 + rolling + climb });
  }
  // A loop ends where it started
  points[points.length - 1] = { ...points[0], distanceM: length };
  return { id: 'prototype-loop', name: 'Prototype loop', loop: true, points };
}

/** m climbed over one lap: the sum of the rises */
export function routeAscent(route: Route): number {
  let ascent = 0;
  for (let i = 1; i < route.points.length; i++)
    ascent += Math.max(
      0,
      route.points[i].elevationM - route.points[i - 1].elevationM,
    );
  return ascent;
}
