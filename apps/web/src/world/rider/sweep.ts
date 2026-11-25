import * as THREE from 'three';

/**
 * The bike's modelling toolkit: shapes swept along a path, shapes turned
 * around an axle, and the cross-sections they are made of. Everything
 * comes out indexed and smooth-shaded, with a uv (u along or around, in
 * metres or turns; v across) and vertex colours, so parts of one material
 * merge into one draw.
 */

export type Section = [number, number][];

/**
 * How far a built surface may stray from the shape as written, m. At 0
 * everything is built as fine as written (the source, looked at close
 * up); above, a circle takes only the sides it needs to stay within it, a
 * straight tube only its two ends, a profile only its corners. A part is
 * then *built* light for the distance it is seen from, its outline clean,
 * where reducing its fine mesh afterwards tears it (a tyre, a chainring)
 */
let tolerance = 0;

/** Builds with this tolerance, m (see above) */
export function withTolerance<T>(value: number, build: () => T): T {
  const before = tolerance;
  tolerance = value;
  try {
    return build();
  } finally {
    tolerance = before;
  }
}

/** The tolerance being built with, m: 0 for the source */
export const builtWithin = () => tolerance;

/**
 * The sides a circle of this radius is drawn with: `most` as written,
 * fewer when the tolerance allows, never under `least`
 */
export function sidesFor(radius: number, most: number, least = 5) {
  if (tolerance <= 0) return most;
  const r = Math.max(radius, tolerance);
  const n = Math.ceil(Math.PI / Math.acos(Math.max(0, 1 - tolerance / r)));
  return Math.min(most, Math.max(least, n));
}

/**
 * Of a polyline's points (in any number of dimensions), those that
 * matter: the others lie within `within` of the line through the kept
 * ones (Douglas-Peucker). `locked` points are always kept
 */
function thin(points: number[][], within: number, locked?: boolean[]) {
  const keep = points.map((_, i) => i === 0 || i === points.length - 1);
  if (locked) locked.forEach((lock, i) => lock && (keep[i] = true));
  const off = (p: number[], a: number[], b: number[]) => {
    let ab = 0;
    let ap = 0;
    for (let k = 0; k < p.length; k += 1) {
      ab += (b[k] - a[k]) ** 2;
      ap += (p[k] - a[k]) * (b[k] - a[k]);
    }
    const f = ab > 0 ? Math.min(1, Math.max(0, ap / ab)) : 0;
    let d = 0;
    for (let k = 0; k < p.length; k += 1)
      d += (p[k] - a[k] - (b[k] - a[k]) * f) ** 2;
    return Math.sqrt(d);
  };
  const split = (from: number, to: number) => {
    let worst = within;
    let at = -1;
    for (let i = from + 1; i < to; i += 1) {
      const d = off(points[i], points[from], points[to]);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at < 0) return;
    keep[at] = true;
    split(from, at);
    split(at, to);
  };
  let from = 0;
  for (let i = 1; i < points.length; i += 1)
    if (keep[i]) {
      split(from, i);
      from = i;
    }
  return keep;
}

/** Signed area of a section: positive when its points turn anticlockwise */
const area = (section: Section) => {
  let sum = 0;
  for (let i = 0; i < section.length; i += 1) {
    const [ax, ay] = section[i];
    const [bx, by] = section[(i + 1) % section.length];
    sum += ax * by - bx * ay;
  }
  return sum / 2;
};

export const anticlockwise = (section: Section) =>
  area(section) < 0 ? [...section].reverse() : section;

export function circle(radius: number, n = 20): Section {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [Math.cos(a) * radius, Math.sin(a) * radius];
  });
}

/** An ellipse: `lateral` across the bike, `depth` in its plane */
export function ellipse(lateral: number, depth: number, n = 22): Section {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [(Math.cos(a) * lateral) / 2, (Math.sin(a) * depth) / 2];
  });
}

/**
 * A truncated airfoil (Kammtail): a rounded nose, flanks tapering back, the
 * tail cut square with soft corners. `nose` picks which way it faces along
 * the section's second axis.
 */
export function kamm(width: number, depth: number, nose: 1 | -1, n = 28) {
  const reach = depth * 0.66;
  const centre = depth / 2 - reach;
  const tail = -depth / 2;
  const soft = depth * 0.06;
  const section: Section = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const b = centre + Math.sin(a) * reach;
    // Smooth maximum: the cut tail with rounded corners
    const cut = soft * Math.log(Math.exp(b / soft) + Math.exp(tail / soft));
    // The flanks narrow towards the tail, as an airfoil's do
    const narrow = 0.72 + 0.28 * Math.min(1, (cut - tail) / (depth * 0.5));
    return [(Math.cos(a) * width * narrow) / 2, cut * nose];
  });
  return anticlockwise(section);
}

/** A rectangle with round corners */
export function rounded(width: number, height: number, radius: number, n = 6) {
  const r = Math.min(radius, width / 2, height / 2);
  const corners: [number, number, number][] = [
    [width / 2 - r, height / 2 - r, 0],
    [-width / 2 + r, height / 2 - r, Math.PI / 2],
    [-width / 2 + r, -height / 2 + r, Math.PI],
    [width / 2 - r, -height / 2 + r, (3 * Math.PI) / 2],
  ];
  const section: Section = [];
  for (const [cx, cy, start] of corners)
    for (let k = 0; k <= n; k += 1) {
      const a = start + (k / n) * (Math.PI / 2);
      section.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  return section;
}

/**
 * A closed section resampled to `count` points evenly along its outline,
 * starting from the point at angle 0: sections of different makes then
 * line up around the tube
 */
export function resample(section: Section, count: number): Section {
  if (section.length === count) return section;
  // Start at the point most along the first axis
  let start = 0;
  for (let i = 1; i < section.length; i += 1)
    if (section[i][0] > section[start][0]) start = i;
  const loop = [
    ...section.slice(start),
    ...section.slice(0, start),
    section[start],
  ];
  const lengths = [0];
  for (let i = 1; i < loop.length; i += 1)
    lengths.push(
      lengths[i - 1] +
        Math.hypot(loop[i][0] - loop[i - 1][0], loop[i][1] - loop[i - 1][1]),
    );
  const total = lengths[lengths.length - 1];
  const out: Section = [];
  let j = 1;
  for (let k = 0; k < count; k += 1) {
    const d = (k / count) * total;
    while (j < loop.length - 1 && lengths[j] < d) j += 1;
    const t = (d - lengths[j - 1]) / (lengths[j] - lengths[j - 1] || 1);
    out.push([
      loop[j - 1][0] + (loop[j][0] - loop[j - 1][0]) * t,
      loop[j - 1][1] + (loop[j][1] - loop[j - 1][1]) * t,
    ]);
  }
  return out;
}

export interface SweepOptions {
  /** The way "across" points at each point of the path: the bike's z */
  lateral?: THREE.Vector3;
  /** Cap both ends */
  caps?: boolean;
  /**
   * How far the caps dome out, over the section's smaller half-size: 0 a
   * flat cut, 1 a full half-round. Rounded by default: a part's end is
   * moulded or machined, never sawn off
   */
  dome?: number;
  /** Colour of the surface at a fraction t along the path */
  colour?: (t: number) => THREE.Color;
  /** Fractions where the colour changes sharply: rings doubled there */
  breaks?: number[];
  /** Rings along the path, at the least */
  rings?: number;
}

const WHITE = new THREE.Color(1, 1, 1);

/**
 * A section swept along a path. `section(t)` gives the cross-section at a
 * fraction t of the way (the same number of points everywhere), laid in
 * the plane across the path: its first axis along `lateral`, its second
 * square to both. u runs along in metres, v around in turns.
 */
export function sweep(
  path: THREE.Vector3[],
  section: (t: number) => Section,
  options: SweepOptions = {},
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
  const length = curve.getLength();
  const count = Math.max(options.rings ?? 2, Math.ceil(length / 0.008) + 1);
  let ts = Array.from({ length: count }, (_, i) => i / (count - 1));
  if (tolerance > 0 && count > 2) {
    // Only the rings that matter: where the path bends, the section
    // changes size, or the paint changes
    const samples = ts.map((t) => {
      const p = curve.getPointAt(t);
      let [w, h] = [0, 0];
      for (const [x, y] of section(t)) {
        w = Math.max(w, Math.abs(x));
        h = Math.max(h, Math.abs(y));
      }
      const c = options.colour?.(t) ?? WHITE;
      const paint = tolerance * 4;
      return [p.x, p.y, p.z, w, h, c.r * paint, c.g * paint, c.b * paint];
    });
    const keep = thin(samples, tolerance);
    ts = ts.filter((_, i) => keep[i]);
  }
  // Doubled rings where the paint changes: a crisp edge
  const breaks = (options.breaks ?? []).filter((b) => b > 0 && b < 1);
  const stations: { t: number; colourAt: number }[] = [];
  for (const t of ts) stations.push({ t, colourAt: t });
  for (const b of breaks) {
    stations.push({ t: b, colourAt: b - 1e-4 });
    stations.push({ t: b, colourAt: b + 1e-4 });
  }
  stations.sort((a, b) => a.t - b.t || a.colourAt - b.colourAt);
  // The domes: rings past each end, shrinking towards the axis
  const dome = options.caps ? (options.dome ?? 0.45) : 0;
  const ends: { scale: number; push: number }[] = stations.map(() => ({
    scale: 1,
    push: 0,
  }));
  if (dome > 0) {
    // Built light, a dome is a chamfer and a tip
    const DOME = tolerance > 0 ? 2 : 5;
    const halfOf = (t: number) => {
      const sec = section(t);
      let lo = Infinity;
      for (const [x, y] of sec) lo = Math.min(lo, Math.hypot(x, y));
      return lo;
    };
    const head: typeof stations = [];
    const tail: typeof stations = [];
    const headEnds: typeof ends = [];
    const tailEnds: typeof ends = [];
    const d0 = halfOf(0) * dome;
    const d1 = halfOf(1) * dome;
    for (let k = DOME; k >= 1; k -= 1) {
      const a = (Math.PI / 2) * (k / (DOME + 0.35));
      head.push({ t: 0, colourAt: 0 });
      headEnds.push({ scale: Math.cos(a), push: -d0 * Math.sin(a) });
    }
    for (let k = 1; k <= DOME; k += 1) {
      const a = (Math.PI / 2) * (k / (DOME + 0.35));
      tail.push({ t: 1, colourAt: 1 });
      tailEnds.push({ scale: Math.cos(a), push: d1 * Math.sin(a) });
    }
    stations.unshift(...head);
    stations.push(...tail);
    ends.unshift(...headEnds);
    ends.push(...tailEnds);
  }
  const lateral = options.lateral ?? new THREE.Vector3(0, 0, 1);
  // Sections may change shape along the way (round to airfoil): each is
  // resampled to the most points any of them has
  let points = Math.max(
    section(0).length,
    section(0.5).length,
    section(1).length,
  );
  if (tolerance > 0) {
    let reach = 0;
    for (const t of [0, 0.5, 1])
      for (const [x, y] of section(t))
        reach = Math.max(reach, Math.hypot(x, y));
    points = sidesFor(reach, points);
  }
  const positions: number[] = [];
  const uvs: number[] = [];
  const colours: number[] = [];
  const ringStarts: number[] = [];
  const tangent = new THREE.Vector3();
  const across = new THREE.Vector3();
  const square = new THREE.Vector3();
  const previous = new THREE.Vector3();
  for (let si = 0; si < stations.length; si += 1) {
    const station = stations[si];
    const { scale, push } = ends[si];
    const p = curve.getPointAt(station.t);
    curve.getTangentAt(station.t, tangent);
    p.addScaledVector(tangent, push);
    // The first ring faces `lateral`; each next one carries the previous
    // ring's frame along (parallel transport), so a tube that turns
    // towards `lateral` never flips or twists
    const reference = ringStarts.length ? previous : lateral;
    across.copy(reference).addScaledVector(tangent, -reference.dot(tangent));
    if (across.lengthSq() < 1e-8)
      across.set(0, 1, 0).addScaledVector(tangent, -tangent.y);
    across.normalize();
    previous.copy(across);
    square.crossVectors(across, tangent).normalize();
    const shape = resample(anticlockwise(section(station.t)), points);
    const colour = options.colour?.(station.colourAt) ?? WHITE;
    ringStarts.push(positions.length / 3);
    // The seam point repeated: the uv wraps cleanly, normals are welded after
    for (let k = 0; k <= points; k += 1) {
      const [a0, b0] = shape[k % points];
      const a = a0 * scale;
      const b = b0 * scale;
      positions.push(
        p.x + across.x * a + square.x * b,
        p.y + across.y * a + square.y * b,
        p.z + across.z * a + square.z * b,
      );
      uvs.push(station.t * length, k / points);
      colours.push(colour.r, colour.g, colour.b);
    }
  }
  const indices: number[] = [];
  for (let r = 0; r + 1 < stations.length; r += 1) {
    if (
      stations[r + 1].t - stations[r].t < 1e-6 &&
      ends[r + 1].push === ends[r].push
    )
      continue;
    const a0 = ringStarts[r];
    const b0 = ringStarts[r + 1];
    for (let k = 0; k < points; k += 1)
      indices.push(a0 + k, b0 + k, a0 + k + 1, b0 + k, b0 + k + 1, a0 + k + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  weld(geometry, stations.length, points, ringStarts, stations, ends);
  if (options.caps)
    return addCaps(geometry, curve, stations, ringStarts, points);
  return geometry;
}

/**
 * Averages the normals of the seam's twin vertices, and of rings doubled
 * at a paint break: smooth across both, as if nothing were split there
 */
function weld(
  geometry: THREE.BufferGeometry,
  rings: number,
  points: number,
  starts: number[],
  stations: { t: number }[],
  ends: { push: number }[],
) {
  const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const n = new THREE.Vector3();
  const join = (a: number, b: number) => {
    n.set(
      normals.getX(a) + normals.getX(b),
      normals.getY(a) + normals.getY(b),
      normals.getZ(a) + normals.getZ(b),
    ).normalize();
    normals.setXYZ(a, n.x, n.y, n.z);
    normals.setXYZ(b, n.x, n.y, n.z);
  };
  for (let r = 0; r < rings; r += 1) join(starts[r], starts[r] + points);
  for (let r = 0; r + 1 < rings; r += 1)
    if (
      stations[r + 1].t - stations[r].t < 1e-6 &&
      ends[r + 1].push === ends[r].push
    )
      for (let k = 0; k <= points; k += 1)
        join(starts[r] + k, starts[r + 1] + k);
}

/** Flat caps on a swept shape's two ends */
function addCaps(
  geometry: THREE.BufferGeometry,
  curve: THREE.CatmullRomCurve3,
  stations: { t: number }[],
  starts: number[],
  points: number,
) {
  const positions = Array.from(geometry.getAttribute('position').array);
  const normals = Array.from(geometry.getAttribute('normal').array);
  const uvs = Array.from(geometry.getAttribute('uv').array);
  const colours = Array.from(geometry.getAttribute('color').array);
  const indices = Array.from(geometry.getIndex()!.array);
  for (const end of [0, stations.length - 1]) {
    const t = stations[end].t;
    const normal = curve.getTangentAt(t).multiplyScalar(end ? 1 : -1);
    // The ring's own middle: past a dome, beyond the path's end
    const centre = new THREE.Vector3();
    for (let k = 0; k < points; k += 1) {
      const v = (starts[end] + k) * 3;
      centre.x += positions[v] / points;
      centre.y += positions[v + 1] / points;
      centre.z += positions[v + 2] / points;
    }
    const first = positions.length / 3;
    positions.push(centre.x, centre.y, centre.z);
    normals.push(normal.x, normal.y, normal.z);
    uvs.push(0, 0);
    const c = starts[end] * 3;
    colours.push(colours[c], colours[c + 1], colours[c + 2]);
    for (let k = 0; k < points; k += 1) {
      const v = (starts[end] + k) * 3;
      positions.push(positions[v], positions[v + 1], positions[v + 2]);
      normals.push(normal.x, normal.y, normal.z);
      uvs.push(0, 0);
      colours.push(colours[v], colours[v + 1], colours[v + 2]);
    }
    for (let k = 0; k < points; k += 1) {
      const a = first + 1 + k;
      const b = first + 1 + ((k + 1) % points);
      // Facing out of the end: the rings run anticlockwise about the
      // path, so a fan in their order faces back along it
      if (end) indices.push(first, b, a);
      else indices.push(first, a, b);
    }
  }
  const capped = new THREE.BufferGeometry();
  capped.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  capped.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  capped.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  capped.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  capped.setIndex(indices);
  return capped;
}

export interface RevolveOptions {
  segments?: number;
  colour?: (v: number) => THREE.Color;
  /** The profile closes on itself */
  closed?: boolean;
  /** Fractions of the profile where the colour changes sharply */
  breaks?: number[];
}

/**
 * A profile turned around the z axis (an axle): each profile point is
 * (radius, z). u runs around in turns, v along the profile 0 to 1. The
 * faces are turned outward whichever way the profile was drawn.
 */
export function revolve(
  profile: [number, number][],
  options: RevolveOptions = {},
): THREE.BufferGeometry {
  const reach = profile.reduce((most, [r]) => Math.max(most, Math.abs(r)), 0);
  const segments = sidesFor(reach, options.segments ?? 96, 6);
  const closed = options.closed ?? false;
  let line = closed ? [...profile, profile[0]] : profile;
  let lengths = [0];
  for (let i = 1; i < line.length; i += 1)
    lengths.push(
      lengths[i - 1] +
        Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]),
    );
  const total = lengths[lengths.length - 1] || 1;
  // Points doubled where the paint changes: a crisp band, nothing denser
  // elsewhere. Each twin takes the colour of its own side
  const sides: number[] = lengths.map((l) => l / total);
  if (options.breaks?.length) {
    const points: [number, number][] = [];
    const at: number[] = [];
    const vs: number[] = [];
    const breaks = [...options.breaks].sort((a, b) => a - b);
    let next = 0;
    for (let i = 0; i < line.length; i += 1) {
      const v = lengths[i] / total;
      while (next < breaks.length && i > 0 && breaks[next] < v) {
        const b = breaks[next];
        const v0 = lengths[i - 1] / total;
        const f = (b - v0) / (v - v0 || 1);
        const p: [number, number] = [
          line[i - 1][0] + (line[i][0] - line[i - 1][0]) * f,
          line[i - 1][1] + (line[i][1] - line[i - 1][1]) * f,
        ];
        points.push(p, p);
        at.push(b * total, b * total);
        vs.push(b - 1e-4, b + 1e-4);
        next += 1;
      }
      points.push(line[i]);
      at.push(lengths[i]);
      vs.push(v);
    }
    line = points;
    lengths = at;
    sides.length = 0;
    sides.push(...vs);
  }
  if (tolerance > 0 && line.length > 2) {
    // Only the profile's corners, and the edges of its paint; each keeps
    // its place along the profile as written, which the shaders count on
    const locked = line.map(
      (p, i) =>
        (i > 0 && line[i - 1] === p) ||
        (i + 1 < line.length && line[i + 1] === p),
    );
    const keep = thin(
      line.map(([r, z]) => [r, z]),
      tolerance * 0.6,
      locked,
    );
    line = line.filter((_, i) => keep[i]);
    lengths = lengths.filter((_, i) => keep[i]);
    const kept = sides.filter((_, i) => keep[i]);
    sides.length = 0;
    sides.push(...kept);
  }
  const positions: number[] = [];
  const uvs: number[] = [];
  const colours: number[] = [];
  for (let s = 0; s <= segments; s += 1) {
    const a = (s / segments) * Math.PI * 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    line.forEach(([r, z], i) => {
      positions.push(r * cos, r * sin, z);
      uvs.push(s / segments, lengths[i] / total);
      const c = options.colour?.(sides[i]) ?? WHITE;
      colours.push(c.r, c.g, c.b);
    });
  }
  const m = line.length;
  const indices: number[] = [];
  for (let s = 0; s < segments; s += 1)
    for (let i = 0; i + 1 < m; i += 1) {
      const a = s * m + i;
      const b = (s + 1) * m + i;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  orientOutward(geometry);
  geometry.computeVertexNormals();
  // The seam around: the first and last columns are the same points
  const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < m; i += 1) {
    const a = i;
    const b = segments * m + i;
    const n = new THREE.Vector3(
      normals.getX(a) + normals.getX(b),
      normals.getY(a) + normals.getY(b),
      normals.getZ(a) + normals.getZ(b),
    ).normalize();
    normals.setXYZ(a, n.x, n.y, n.z);
    normals.setXYZ(b, n.x, n.y, n.z);
  }
  return geometry;
}

/**
 * Turns a surface's faces to face away from its middle: summed over the
 * faces, the normal must point away from the centroid of the shape
 */
export function orientOutward(geometry: THREE.BufferGeometry) {
  const p = geometry.getAttribute('position');
  const index = geometry.getIndex()!;
  const centre = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 1)
    centre.add(new THREE.Vector3().fromBufferAttribute(p, i));
  centre.divideScalar(p.count);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let sum = 0;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(p, index.getX(i));
    b.fromBufferAttribute(p, index.getX(i + 1));
    c.fromBufferAttribute(p, index.getX(i + 2));
    const n = new THREE.Vector3()
      .subVectors(b, a)
      .cross(new THREE.Vector3().subVectors(c, a));
    const m = a.clone().add(b).add(c).divideScalar(3).sub(centre);
    // In the wheel's plane only: the axle direction says nothing of out
    m.z = 0;
    sum += n.dot(m);
  }
  if (sum < 0) {
    const flipped = Array.from(index.array);
    for (let i = 0; i < flipped.length; i += 3)
      [flipped[i + 1], flipped[i + 2]] = [flipped[i + 2], flipped[i + 1]];
    geometry.setIndex(flipped);
  }
}

/** Every geometry ready to merge: indexed, with uv, normal and colour */
export function prepare(
  geometry: THREE.BufferGeometry,
  colour?: THREE.Color,
): THREE.BufferGeometry {
  const g = geometry.index
    ? geometry
    : geometry.setIndex(
        Array.from(
          { length: geometry.getAttribute('position').count },
          (_, i) => i,
        ),
      );
  for (const name of Object.keys(g.attributes))
    if (!['position', 'normal', 'uv', 'color'].includes(name))
      g.deleteAttribute(name);
  const count = g.getAttribute('position').count;
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('uv'))
    g.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array(count * 2), 2),
    );
  if (!g.getAttribute('color') || colour) {
    const c = colour ?? WHITE;
    const colours = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) colours.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  }
  return g;
}
