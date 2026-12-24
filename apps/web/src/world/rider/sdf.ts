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
