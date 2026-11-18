import type { IslandRoute } from './routes';

/**
 * Where a rider is on a route: position, heading, grade, and how much the
 * line bends there.
 *
 * Riders follow a line, not the road's samples: the route's centreline
 * smoothed over a few metres, the way a rider carries momentum through a
 * bend and across a junction where two roads meet at an angle. Heading and
 * curvature are blended between samples, so neither ever jumps.
 */

interface Line {
  xs: Float32Array;
  zs: Float32Array;
  /** Heading at each sample, rad, unwrapped */
  headings: Float64Array;
  /** Curvature at each sample, 1/m: positive turning towards +z from +x */
  curvatures: Float64Array;
}

const lines = new WeakMap<IslandRoute, Line>();

/** Smoothing strengths tried, σ in samples (4 m each): light to strong */
const LEVELS = [0.8, 1.6, 2.8, 4.5, 7];
/** The tightest bend a rider's line takes, m: as wide as a hairpin's */
const MIN_RADIUS = 9;
/** The most the line strays from the road's centreline, m: it stays in its lane */
const MAX_STRAY = 1.4;
/** More room at a junction, m */
const JUNCTION_STRAY = 9;

function ridingLine(route: IslandRoute): Line {
  const cached = lines.get(route);
  if (cached) return cached;
  const n = route.xs.length;
  // A loop is smoothed round its seam only where it carries straight on
  // through it; a route that sets off back the way it came in is not
  const seam = () => {
    const k = Math.min(4, n - 2);
    const ax = route.xs[n - 1] - route.xs[n - 1 - k];
    const az = route.zs[n - 1] - route.zs[n - 1 - k];
    const bx = route.xs[k] - route.xs[0];
    const bz = route.zs[k] - route.zs[0];
    return (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1);
  };
  const round = route.loop && seam() > 0.5;
  const wrap = (i: number) =>
    round
      ? ((i % (n - 1)) + (n - 1)) % (n - 1)
      : Math.min(n - 1, Math.max(0, i));
  /** The route's line, Gaussian-smoothed at σ samples */
  const smoothed = (sigma: number) => {
    const radius = Math.ceil(sigma * 3);
    const weights = Array.from({ length: radius * 2 + 1 }, (_, k) =>
      Math.exp(-(((k - radius) / sigma) ** 2) / 2),
    );
    const xs = new Float32Array(n);
    const zs = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      let x = 0;
      let z = 0;
      let total = 0;
      for (let k = -radius; k <= radius; k += 1) {
        const j = wrap(i + k);
        const w = weights[k + radius];
        x += route.xs[j] * w;
        z += route.zs[j] * w;
        total += w;
      }
      xs[i] = x / total;
      zs[i] = z / total;
    }
    return { xs, zs };
  };
  const candidates = LEVELS.map(smoothed);
  /** The radius of a line's bend at sample i, m */
  const radiusAt = (
    line: { xs: Float32Array; zs: Float32Array },
    i: number,
  ) => {
    const a = wrap(i - 1);
    const b = wrap(i + 1);
    const ax = line.xs[i] - line.xs[a];
    const az = line.zs[i] - line.zs[a];
    const bx = line.xs[b] - line.xs[i];
    const bz = line.zs[b] - line.zs[i];
    const turn = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
    return (Math.hypot(ax, az) + Math.hypot(bx, bz)) / 2 / Math.max(1e-6, turn);
  };
  // Each sample: the lightest smoothing that keeps the bend wide enough
  const need = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    let level = LEVELS.length - 1;
    for (let l = 0; l < LEVELS.length; l += 1)
      if (radiusAt(candidates[l], i) >= MIN_RADIUS) {
        level = l;
        break;
      }
    need[i] = level;
  }
  // But never so smooth that it leaves its lane: in a hairpin the road
  // itself is the limit. Through a junction the whole of its surface is
  // there to sweep round the corner on.
  const limit = new Float32Array(n).fill(MAX_STRAY);
  for (const joint of [...route.joints, ...(round ? [0, n - 1] : [])])
    for (let k = -8; k <= 8; k += 1) {
      const i = wrap(joint + k);
      limit[i] = Math.max(
        limit[i],
        MAX_STRAY + JUNCTION_STRAY * (1 - Math.abs(k) / 9),
      );
    }
  const allowed = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    let level = 0;
    for (let l = 1; l < LEVELS.length; l += 1) {
      const stray = Math.hypot(
        candidates[l].xs[i] - route.xs[i],
        candidates[l].zs[i] - route.zs[i],
      );
      if (stray > limit[i]) break;
      level = l;
    }
    allowed[i] = level;
  }
  // Held a little before and after the bend, and eased in and out
  const SPAN = 8;
  const held = need.map((_, i) => {
    let m = 0;
    let cap = LEVELS.length - 1;
    for (let k = -SPAN; k <= SPAN; k += 1) {
      m = Math.max(m, need[wrap(i + k)]);
      cap = Math.min(cap, allowed[wrap(i + k)]);
    }
    return Math.min(m, cap);
  });
  const level = held.map((_, i) => {
    let sum = 0;
    for (let k = -SPAN; k <= SPAN; k += 1) sum += held[wrap(i + k)];
    return sum / (2 * SPAN + 1);
  });
  const xs = new Float32Array(n);
  const zs = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const low = Math.min(LEVELS.length - 2, Math.floor(level[i]));
    const t = level[i] - low;
    xs[i] =
      candidates[low].xs[i] +
      (candidates[low + 1].xs[i] - candidates[low].xs[i]) * t;
    zs[i] =
      candidates[low].zs[i] +
      (candidates[low + 1].zs[i] - candidates[low].zs[i]) * t;
  }
  // A line that starts and ends at the route's own ends
  if (!round) {
    xs[0] = route.xs[0];
    zs[0] = route.zs[0];
    xs[n - 1] = route.xs[n - 1];
    zs[n - 1] = route.zs[n - 1];
  }
  const headings = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const a = wrap(i - 1);
    const b = wrap(i + 1);
    const h = Math.atan2(zs[b] - zs[a], xs[b] - xs[a]);
    // Unwrapped, so blending two neighbours never spins the long way round
    if (i === 0) headings[i] = h;
    else {
      let d = h - headings[i - 1];
      d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
      headings[i] = headings[i - 1] + d;
    }
  }
  const curvatures = new Float64Array(n);
  for (let i = 1; i + 1 < n; i += 1) {
    const ds = Math.hypot(xs[i + 1] - xs[i - 1], zs[i + 1] - zs[i - 1]) || 1;
    curvatures[i] = (headings[i + 1] - headings[i - 1]) / ds;
  }
  const line = { xs, zs, headings, curvatures };
  lines.set(route, line);
  return line;
}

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
  const t = Math.min(1, Math.max(0, (d - a.distanceM) / span));
  const line = ridingLine(route);
  const next = Math.min(points.length - 1, low + 1);
  const x = line.xs[low] + (line.xs[next] - line.xs[low]) * t;
  const z = line.zs[low] + (line.zs[next] - line.zs[low]) * t;
  const y = a.elevationM + (b.elevationM - a.elevationM) * t;
  const heading =
    line.headings[low] + (line.headings[next] - line.headings[low]) * t;
  return {
    x,
    y,
    z,
    dx: Math.cos(heading),
    dz: Math.sin(heading),
    /** Heading, rad, continuous along the route */
    heading,
    curvature:
      line.curvatures[low] + (line.curvatures[next] - line.curvatures[low]) * t,
    grade: (b.elevationM - a.elevationM) / span,
  };
}
