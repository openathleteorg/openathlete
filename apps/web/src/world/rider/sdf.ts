/**
 * Signed distance fields for sculpting the rider: a few primitives
 * (spheres, ellipsoids, round cones, rounded boxes), each placed in its own
 * frame, combined in order with smooth unions and subtractions so the parts
 * melt into each other like modelling clay. Plain numbers, no allocation in
 * the hot path: a body is evaluated a few hundred thousand times when it is
 * meshed.
 */

export type Vec3 = [number, number, number];

/** A frame: rows of the rotation that takes world offsets into local axes */
export type Basis = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export const IDENTITY: Basis = [1, 0, 0, 0, 1, 0, 0, 0, 1];

const length3 = (x: number, y: number, z: number) =>
  Math.sqrt(x * x + y * y + z * z);

/** A basis whose local x runs along `axis`, local y as close to `up` as can be */
export function basisAlong(axis: Vec3, up: Vec3 = [0, 1, 0]): Basis {
  const l = length3(...axis) || 1;
  const x: Vec3 = [axis[0] / l, axis[1] / l, axis[2] / l];
  // z = x × up, y = z × x
  let z: Vec3 = [
    x[1] * up[2] - x[2] * up[1],
    x[2] * up[0] - x[0] * up[2],
    x[0] * up[1] - x[1] * up[0],
  ];
  let lz = length3(...z);
  if (lz < 1e-6) {
    z = [x[1], -x[0], 0];
    if (length3(...z) < 1e-6) z = [0, x[2], -x[1]];
    lz = length3(...z);
  }
  z = [z[0] / lz, z[1] / lz, z[2] / lz];
  const y: Vec3 = [
    z[1] * x[2] - z[2] * x[1],
    z[2] * x[0] - z[0] * x[2],
    z[0] * x[1] - z[1] * x[0],
  ];
  return [...x, ...y, ...z];
}

/** A basis from Euler angles (rad) about x, then y, then z, as rows */
export function basisEuler(rx: number, ry: number, rz: number): Basis {
  const [cx, sx, cy, sy, cz, sz] = [
    Math.cos(rx),
    Math.sin(rx),
    Math.cos(ry),
    Math.sin(ry),
    Math.cos(rz),
    Math.sin(rz),
  ];
  // R = Rz Ry Rx; its rows are the local axes expressed in world: we store R^T rows
  const r = [
    cy * cz,
    sx * sy * cz - cx * sz,
    cx * sy * cz + sx * sz,
    cy * sz,
    sx * sy * sz + cx * cz,
    cx * sy * sz - sx * cz,
    -sy,
    sx * cy,
    cx * cy,
  ];
  // Rows of R^T: the columns of R
  return [r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]];
}

/** A primitive: its distance, a bounding sphere, and the tag it paints */
export interface Primitive {
  distance(x: number, y: number, z: number): number;
  /** Bounding sphere: the primitive lies within `radius` of `centre` */
  centre: Vec3;
  radius: number;
}

export function sphere(c: Vec3, r: number): Primitive {
  return {
    centre: c,
    radius: r,
    distance: (x, y, z) => length3(x - c[0], y - c[1], z - c[2]) - r,
  };
}

/**
 * An ellipsoid with radii `r` along its frame's axes. Quilez's bound: not
 * exact away from it, close to the surface, which is all the mesher reads.
 */
export function ellipsoid(c: Vec3, r: Vec3, b: Basis = IDENTITY): Primitive {
  const [r0, r1, r2] = r;
  return {
    centre: c,
    radius: Math.max(r0, r1, r2),
    distance: (x, y, z) => {
      const dx = x - c[0];
      const dy = y - c[1];
      const dz = z - c[2];
      const lx = b[0] * dx + b[1] * dy + b[2] * dz;
      const ly = b[3] * dx + b[4] * dy + b[5] * dz;
      const lz = b[6] * dx + b[7] * dy + b[8] * dz;
      const k0 = length3(lx / r0, ly / r1, lz / r2);
      const k1 = length3(lx / (r0 * r0), ly / (r1 * r1), lz / (r2 * r2));
      if (k1 < 1e-9) return -Math.min(r0, r1, r2);
      // Off a flat ellipsoid's axes the bound falls short of the distance
      // to its bounding sphere, which the sculpture's skipping relies on:
      // never below it, or the blend jumps where the skipping starts and
      // draws a stepped seam across the surface
      return Math.max(
        (k0 * (k0 - 1)) / k1,
        length3(dx, dy, dz) - Math.max(r0, r1, r2),
      );
    },
  };
}

/** A cone with rounded ends: radius ra at a, rb at b (Quilez, exact) */
export function roundCone(a: Vec3, b: Vec3, ra: number, rb: number): Primitive {
  const bax = b[0] - a[0];
  const bay = b[1] - a[1];
  const baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = ra - rb;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const half = Math.sqrt(l2) / 2;
  return {
    centre: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
    radius: half + Math.max(ra, rb),
    distance: (x, y, z) => {
      const pax = x - a[0];
      const pay = y - a[1];
      const paz = z - a[2];
      const yy = pax * bax + pay * bay + paz * baz;
      const zz = yy - l2;
      const qx = pax * l2 - bax * yy;
      const qy = pay * l2 - bay * yy;
      const qz = paz * l2 - baz * yy;
      const x2 = qx * qx + qy * qy + qz * qz;
      const y2 = yy * yy * l2;
      const z2 = zz * zz * l2;
      const k = Math.sign(rr) * rr * rr * x2;
      if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
      if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
      return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
    },
  };
}

export const capsule = (a: Vec3, b: Vec3, r: number) => roundCone(a, b, r, r);

/** A box of half-sizes `h`, its edges rounded by `r` */
export function roundBox(
  c: Vec3,
  h: Vec3,
  r: number,
  b: Basis = IDENTITY,
): Primitive {
  return {
    centre: c,
    radius: length3(...h),
    distance: (x, y, z) => {
      const dx = x - c[0];
      const dy = y - c[1];
      const dz = z - c[2];
      const qx = Math.abs(b[0] * dx + b[1] * dy + b[2] * dz) - h[0] + r;
      const qy = Math.abs(b[3] * dx + b[4] * dy + b[5] * dz) - h[1] + r;
      const qz = Math.abs(b[6] * dx + b[7] * dy + b[8] * dz) - h[2] + r;
      return (
        length3(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
        Math.min(Math.max(qx, Math.max(qy, qz)), 0) -
        r
      );
    },
  };
}

/** A torus round local x... in the plane of its frame's y and z, radius R, tube r */
export function torus(
  c: Vec3,
  R: number,
  r: number,
  b: Basis = IDENTITY,
): Primitive {
  return {
    centre: c,
    radius: R + r,
    distance: (x, y, z) => {
      const dx = x - c[0];
      const dy = y - c[1];
      const dz = z - c[2];
      const lx = b[0] * dx + b[1] * dy + b[2] * dz;
      const ly = b[3] * dx + b[4] * dy + b[5] * dz;
      const lz = b[6] * dx + b[7] * dy + b[8] * dz;
      const q = Math.sqrt(ly * ly + lz * lz) - R;
      return Math.sqrt(q * q + lx * lx) - r;
    },
  };
}

/** A half-space: inside where the point is behind the plane through c along n */
export function halfSpace(c: Vec3, n: Vec3): Primitive {
  const l = length3(...n) || 1;
  const [nx, ny, nz] = [n[0] / l, n[1] / l, n[2] / l];
  return {
    centre: c,
    radius: Infinity,
    distance: (x, y, z) => (x - c[0]) * nx + (y - c[1]) * ny + (z - c[2]) * nz,
  };
}

/** A shell: the band of thickness t round a primitive's surface */
export function shell(p: Primitive, t: number): Primitive {
  return {
    centre: p.centre,
    radius: p.radius + t,
    distance: (x, y, z) => Math.abs(p.distance(x, y, z)) - t / 2,
  };
}

/** Intersection of primitives, sharp or smooth */
export function intersect(parts: Primitive[], k = 0): Primitive {
  const finite = parts.filter((p) => Number.isFinite(p.radius));
  const best = finite.reduce(
    (a, b) => (a.radius < b.radius ? a : b),
    finite[0],
  );
  return {
    centre: best.centre,
    radius: best.radius,
    distance: (x, y, z) => {
      let d = parts[0].distance(x, y, z);
      for (let i = 1; i < parts.length; i += 1)
        d = smax(d, parts[i].distance(x, y, z), k);
      return d;
    },
  };
}

/** Polynomial smooth minimum: blends within k */
export function smin(a: number, b: number, k: number) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

/** One step of a sculpt: add or carve a primitive, blended over k */
export interface Step {
  shape: Primitive;
  /** Carves instead of adding */
  carve?: boolean;
  k: number;
  /** What it paints: a region of the surface, read back per vertex */
  tag: number;
  /**
   * Paints only where the surface is this close to the step's own shape,
   * m, over whatever is nearest: for small features (brows) that the
   * nearest-shape rule would smear onto their neighbours
   */
  exact?: number;
}

/**
 * A sculpture: steps applied in order. Each step's bounding sphere lets the
 * evaluation skip it wherever it cannot change the result, which is most
 * of the body most of the time.
 */
export class Sculpture {
  constructor(readonly steps: Step[]) {}

  distance(x: number, y: number, z: number): number {
    let d = Infinity;
    for (const step of this.steps) {
      const s = step.shape;
      const bound =
        s.radius === Infinity
          ? -Infinity
          : length3(x - s.centre[0], y - s.centre[1], z - s.centre[2]) -
            s.radius;
      if (step.carve) {
        // smax(d, -p, k) changes d only where -p > d - k, that is p < k - d
        if (bound > step.k - d) continue;
        d = smax(d, -s.distance(x, y, z), step.k);
      } else {
        if (bound > d + step.k) continue;
        d = smin(d, s.distance(x, y, z), step.k);
      }
    }
    return d;
  }

  /**
   * The tag painted at a point: the added step nearest to it, unless a
   * carving step is (its tag then paints the hollow it made)
   */
  tag(x: number, y: number, z: number): number {
    let best = Infinity;
    let tag = 0;
    let exact = -1;
    for (const step of this.steps) {
      const s = step.shape;
      if (s.radius !== Infinity) {
        const bound =
          length3(x - s.centre[0], y - s.centre[1], z - s.centre[2]) - s.radius;
        if (bound > best && (step.exact === undefined || bound > step.exact))
          continue;
      }
      const d = Math.abs(s.distance(x, y, z));
      if (step.exact !== undefined) {
        if (d < step.exact) exact = step.tag;
        continue;
      }
      // A carving tag wins only very close: it paints the hollow's lining
      const weighed = step.carve ? d * 1.6 : d;
      if (weighed < best) {
        best = weighed;
        tag = step.tag;
      }
    }
    return exact >= 0 ? exact : tag;
  }
}
