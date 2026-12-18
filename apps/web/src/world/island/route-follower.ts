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
  /** Distance along the line itself to each sample, m */
  lengths: Float64Array;
}

const lines = new WeakMap<IslandRoute, Line>();

/** The riding line's spacing once resampled, m */
const FINE = 0.5;

/**
 * The line resampled every half metre along itself, then smoothed a
 * little: taken between the route's samples, a few metres apart and
 * spaced unevenly where the line cuts a bend, the rider moved on chords,
 * turning at each sample and changing pace from one chord to the next
 */
function resample(xs: Float32Array, zs: Float32Array, round: boolean): Line {
  const n = xs.length;
  const cumulative = new Float64Array(n);
  for (let i = 1; i < n; i += 1)
    cumulative[i] =
      cumulative[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  const total = cumulative[n - 1];
  const m = Math.max(2, Math.round(total / FINE) + 1);
  let fx = new Float32Array(m);
  let fz = new Float32Array(m);
  let k = 0;
  for (let j = 0; j < m; j += 1) {
    const s = (j / (m - 1)) * total;
    while (k < n - 2 && cumulative[k + 1] < s) k += 1;
    const span = cumulative[k + 1] - cumulative[k] || 1;
    const t = Math.min(1, Math.max(0, (s - cumulative[k]) / span));
    fx[j] = xs[k] + (xs[k + 1] - xs[k]) * t;
    fz[j] = zs[k] + (zs[k + 1] - zs[k]) * t;
  }
  // The chords' corners rounded off over a couple of metres
  const SIGMA = 4;
  const radius = SIGMA * 3;
  const weights = Array.from({ length: radius * 2 + 1 }, (_, i) =>
    Math.exp(-(((i - radius) / SIGMA) ** 2) / 2),
  );
  const at = (j: number) =>
    round
      ? ((j % (m - 1)) + (m - 1)) % (m - 1)
      : Math.min(m - 1, Math.max(0, j));
  const sx = new Float32Array(m);
  const sz = new Float32Array(m);
  for (let j = 0; j < m; j += 1) {
    let x = 0;
    let z = 0;
    let w = 0;
    for (let i = -radius; i <= radius; i += 1) {
      x += fx[at(j + i)] * weights[i + radius];
      z += fz[at(j + i)] * weights[i + radius];
      w += weights[i + radius];
    }
    sx[j] = x / w;
    sz[j] = z / w;
  }
  if (!round) {
    sx[0] = fx[0];
    sz[0] = fz[0];
    sx[m - 1] = fx[m - 1];
    sz[m - 1] = fz[m - 1];
  }
  fx = sx;
  fz = sz;
  const headings = new Float64Array(m);
  for (let j = 0; j < m; j += 1) {
    const a = at(j - 1);
    const b = at(j + 1);
    const h = Math.atan2(fz[b] - fz[a], fx[b] - fx[a]);
    // Unwrapped, so blending two neighbours never spins the long way round
    if (j === 0) headings[j] = h;
    else {
      let d = h - headings[j - 1];
      d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
      headings[j] = headings[j - 1] + d;
    }
  }
  const curvatures = new Float64Array(m);
  for (let j = 1; j + 1 < m; j += 1) {
    const ds = Math.hypot(fx[j + 1] - fx[j - 1], fz[j + 1] - fz[j - 1]) || 1;
    curvatures[j] = (headings[j + 1] - headings[j - 1]) / ds;
  }
  const lengths = new Float64Array(m);
  for (let j = 1; j < m; j += 1)
    lengths[j] =
      lengths[j - 1] + Math.hypot(fx[j] - fx[j - 1], fz[j] - fz[j - 1]);
  return { xs: fx, zs: fz, headings, curvatures, lengths };
}

/** The riding lane: this far right of the road's middle, m */
export const LANE = 1.6;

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
  // The lane, before any smoothing: the line is drawn in it, so the
  // rider keeps an even pace along it and points along it. Offset after
  // smoothing, it was squeezed and stretched in the tight corners
  const raw = { xs: new Float32Array(n), zs: new Float32Array(n) };
  for (let i = 0; i < n; i += 1) {
    const a = wrap(i - 1);
    const b = wrap(i + 1);
    const tx = route.xs[b] - route.xs[a];
    const tz = route.zs[b] - route.zs[a];
    const l = Math.hypot(tx, tz) || 1;
    // Right of the direction ridden (dx, dz) is (-dz, dx)
    raw.xs[i] = route.xs[i] - (tz / l) * LANE;
    raw.zs[i] = route.zs[i] + (tx / l) * LANE;
  }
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
        x += raw.xs[j] * w;
        z += raw.zs[j] * w;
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
        candidates[l].xs[i] - raw.xs[i],
        candidates[l].zs[i] - raw.zs[i],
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
    xs[0] = raw.xs[0];
    zs[0] = raw.zs[0];
    xs[n - 1] = raw.xs[n - 1];
    zs[n - 1] = raw.zs[n - 1];
  }
  const line = resample(xs, zs, round);
  lines.set(route, line);
  return line;
}

export function poseOnRoute(route: IslandRoute, distanceM: number) {
  const points = route.points;
  const length = points[points.length - 1].distanceM;
  const d = route.loop
    ? ((distanceM % length) + length) % length
    : Math.min(distanceM, length);
  /** The sample at or before `value` in an increasing list, and how far past */
  const locate = (
    value: number,
    at: (i: number) => number,
    count = points.length,
  ) => {
    let low = 0;
    let high = count - 2;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (at(mid) <= value) low = mid;
      else high = mid - 1;
    }
    const span = at(low + 1) - at(low) || 1;
    return { low, t: Math.min(1, Math.max(0, (value - at(low)) / span)) };
  };
  // The height and the grade from the road, at the distance ridden
  const road = locate(d, (i) => points[i].distanceM);
  const a = points[road.low];
  const b = points[road.low + 1] ?? a;
  const span = b.distanceM - a.distanceM || 1;
  const y = a.elevationM + (b.elevationM - a.elevationM) * road.t;
  // Where on the riding line: as far along the line as the distance
  // ridden is along the road, so the rider moves at an even pace on
  // screen. Taken at the road's samples it slowed where the line cuts a
  // bend and lurched where it sweeps across a junction
  const line = ridingLine(route);
  const total = line.lengths[line.lengths.length - 1];
  const along = locate(
    (d / length) * total,
    (i) => line.lengths[i],
    line.lengths.length,
  );
  const low = along.low;
  const t = along.t;
  const next = Math.min(line.xs.length - 1, low + 1);
  const x = line.xs[low] + (line.xs[next] - line.xs[low]) * t;
  const z = line.zs[low] + (line.zs[next] - line.zs[low]) * t;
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
