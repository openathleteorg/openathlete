import * as THREE from 'three';

import type { IslandRoute } from '../routes';

/** Where a rider is on a route: position, heading and grade */
export function poseOnRoute(route: IslandRoute, distanceM: number) {
  const points = route.points;
  const length = points[points.length - 1].distanceM;
  const d = route.loop
    ? ((distanceM % length) + length) % length
    : Math.min(distanceM, length);
  let low = 0;
  let high = points.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (points[mid].distanceM <= d) low = mid;
    else high = mid - 1;
  }
  const a = points[low];
  const b = points[low + 1] ?? a;
  const span = b.distanceM - a.distanceM || 1;
  const t = (d - a.distanceM) / span;
  const x = route.xs[low] + (route.xs[low + 1] - route.xs[low]) * t;
  const z = route.zs[low] + (route.zs[low + 1] - route.zs[low]) * t;
  const y = a.elevationM + (b.elevationM - a.elevationM) * t;
  // Heading over ±10 m, smoother than sample to sample
  const ahead = Math.min(points.length - 1, low + 3);
  const behind = Math.max(0, low - 2);
  const heading = new THREE.Vector2(
    route.xs[ahead] - route.xs[behind],
    route.zs[ahead] - route.zs[behind],
  ).normalize();
  return {
    x,
    y,
    z,
    dx: heading.x,
    dz: heading.y,
    grade: (b.elevationM - a.elevationM) / span,
  };
}
