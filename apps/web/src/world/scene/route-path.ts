import {
  type Route,
  elevationAt,
  routeLength,
  wrapDistance,
} from '../route/route';
import { rng } from './random';

/**
 * Where a route runs on the ground. The ride is one-dimensional (distance
 * along the route); this maps that distance to a point and a heading, the
 * height coming from the route's own profile so the 3D road climbs exactly
 * where the physics climbs.
 */
export interface RoutePath {
  route: Route;
  /** Samples every SAMPLE_M metres: x and z (metres), distance along */
  xs: Float32Array;
  zs: Float32Array;
  distances: Float32Array;
  length: number;
}

const SAMPLE_M = 2;

/**
 * A closed loop around the origin, star-shaped (one point per angle, at a
 * radius that wanders), so it never crosses itself, drawn through a
 * centripetal Catmull-Rom spline (no cusps or loops between control points,
 * Yuksel, Schaefer & Keyser 2011). Scaled so its length is the route's.
 */
export function loopPath(route: Route, seed: number, controls = 12): RoutePath {
  const random = rng(seed);
  const points: [number, number][] = [];
  let radius = 1;
  for (let i = 0; i < controls; i += 1) {
    radius = Math.min(1.35, Math.max(0.7, radius + (random() - 0.5) * 0.45));
    const angle = (i / controls) * Math.PI * 2 + (random() - 0.5) * 0.25;
    points.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
  }
  // Dense polyline of the spline, then resampled at even distances
  const dense: [number, number][] = [];
  const steps = 200;
  for (let i = 0; i < controls; i += 1) {
    const p0 = points[(i - 1 + controls) % controls];
    const p1 = points[i];
    const p2 = points[(i + 1) % controls];
    const p3 = points[(i + 2) % controls];
    for (let s = 0; s < steps; s += 1)
      dense.push(centripetal(p0, p1, p2, p3, s / steps));
  }
  dense.push(dense[0]);
  let unitLength = 0;
  for (let i = 1; i < dense.length; i += 1)
    unitLength += Math.hypot(
      dense[i][0] - dense[i - 1][0],
      dense[i][1] - dense[i - 1][1],
    );
  const length = routeLength(route);
  const scale = length / unitLength;
  const count = Math.ceil(length / SAMPLE_M) + 1;
  const xs = new Float32Array(count);
  const zs = new Float32Array(count);
  const distances = new Float32Array(count);
  let walked = 0;
  let j = 1;
  for (let k = 0; k < count; k += 1) {
    const target = Math.min(length, k * SAMPLE_M) / scale;
    while (j < dense.length - 1) {
      const step = Math.hypot(
        dense[j][0] - dense[j - 1][0],
        dense[j][1] - dense[j - 1][1],
      );
      if (walked + step >= target) break;
      walked += step;
      j += 1;
    }
    const a = dense[j - 1];
    const b = dense[j];
    const step = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const t = Math.min(1, Math.max(0, (target - walked) / step));
    xs[k] = (a[0] + (b[0] - a[0]) * t) * scale;
    zs[k] = (a[1] + (b[1] - a[1]) * t) * scale;
    distances[k] = Math.min(length, k * SAMPLE_M);
  }
  return { route, xs, zs, distances, length };
}

export function centripetal(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  t: number,
): [number, number] {
  // Barry and Goldman's pyramidal form with knot spacing |Δ|^0.5
  const knot = (a: [number, number], b: [number, number], ti: number) =>
    ti + Math.max(1e-6, Math.hypot(b[0] - a[0], b[1] - a[1]) ** 0.5);
  const t0 = 0;
  const t1 = knot(p0, p1, t0);
  const t2 = knot(p1, p2, t1);
  const t3 = knot(p2, p3, t2);
  const u = t1 + (t2 - t1) * t;
  const lerp = (
    a: [number, number],
    b: [number, number],
    ta: number,
    tb: number,
  ): [number, number] => {
    const w = (u - ta) / (tb - ta);
    return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
  };
  const a1 = lerp(p0, p1, t0, t1);
  const a2 = lerp(p1, p2, t1, t2);
  const a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2);
  const b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

export interface PathPose {
  x: number;
  y: number;
  z: number;
  /** Unit direction of travel on the ground */
  dx: number;
  dz: number;
}

/** Position and heading at a distance along the route */
export function poseAt(path: RoutePath, distanceM: number): PathPose {
  const d = wrapDistance(path.route, distanceM);
  const i = Math.min(path.xs.length - 2, Math.floor(d / SAMPLE_M));
  const t = (d - path.distances[i]) / SAMPLE_M;
  const x = path.xs[i] + (path.xs[i + 1] - path.xs[i]) * t;
  const z = path.zs[i] + (path.zs[i + 1] - path.zs[i]) * t;
  // Heading over ±6 m: smooth across sample corners
  const ahead = sample(path, d + 6);
  const behind = sample(path, d - 6);
  const dx = ahead[0] - behind[0];
  const dz = ahead[1] - behind[1];
  const norm = Math.hypot(dx, dz) || 1;
  return {
    x,
    y: elevationAt(path.route, d),
    z,
    dx: dx / norm,
    dz: dz / norm,
  };
}

function sample(path: RoutePath, distanceM: number): [number, number] {
  const d = wrapDistance(path.route, distanceM);
  const i = Math.min(path.xs.length - 2, Math.floor(d / SAMPLE_M));
  const t = (d - path.distances[i]) / SAMPLE_M;
  return [
    path.xs[i] + (path.xs[i + 1] - path.xs[i]) * t,
    path.zs[i] + (path.zs[i + 1] - path.zs[i]) * t,
  ];
}

export const PATH_SAMPLE_M = SAMPLE_M;
