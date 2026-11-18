import * as THREE from 'three';

import { cranium, eyes } from './head';
import type { Primitive, Vec3 } from './sdf';
import type { GlassesStyle, HelmetStyle } from './spec';

/**
 * What a rider wears on the head: the helmets (a vented road helmet, an
 * aero helmet, a cotton cap) and the glasses, in the head bone's frame
 * (x forward, y up, z the left ear, origin the top of the neck), built
 * for a 0.265 m head and scaled by `k`.
 *
 * Unlike the head and the body they are not meshed from distance fields:
 * a grid of a few millimetres would leave every vent and every lens edge
 * stair-stepped. Each is a parametric surface instead (the helmet's shell,
 * the lens's curve), its holes and outline cut by smooth masks to a
 * fraction of a grid cell, with a thickness and walls round every cut:
 * crisp vents with their foam showing inside, a lens edge as clean as a
 * moulded one. Straps and frames are swept along paths that keep clear of
 * the face. Proportions from photographs of a vented road helmet (Giro
 * Synthe), an aero helmet (Kask Utopia), cycling glasses (100% S2,
 * Shimano S71R) and their usual sizes: a road helmet about 26 cm long and
 * 21 cm wide, its shell 1.6 cm thick.
 */

/** Regions of a helmet's surface, the order of the helmet's colours */
export const HELMET_REGION = {
  shell: 0,
  accent: 1,
  foam: 2,
  strap: 3,
} as const;

/** The distance to the head's surface (negative inside), in the head's frame */
export type HeadField = (x: number, y: number, z: number) => number;

// The shells ------------------------------------------------------------------

interface Shell {
  /** Centre of the shell's ellipsoid */
  c: Vec3;
  /** Half-length forward, half-length back, half-height, half-width */
  front: number;
  back: number;
  up: number;
  side: number;
  /** Thickness of the shell */
  thickness: number;
  /** Height of the rim straight ahead, at the sides, straight behind */
  rim: [number, number, number];
}

/** A road helmet: long and low, its rim above the brows and down to the nape */
const ROAD: Shell = {
  c: [-0.012, 0.1, 0],
  // Two and a half centimetres of foam over the brow, as real ones have
  front: 0.152,
  back: 0.154,
  up: 0.14,
  side: 0.113,
  thickness: 0.016,
  rim: [0.124, 0.104, 0.058],
};

/** An aero helmet: smooth, fuller, drawn out into a short rounded tail */
const AERO: Shell = {
  c: [-0.02, 0.1, 0],
  front: 0.16,
  back: 0.2,
  up: 0.137,
  side: 0.115,
  thickness: 0.015,
  rim: [0.122, 0.1, 0.064],
};

/** A cotton cap: close round the cranium, low over the forehead */
const CAP: Shell = {
  c: [-0.006, 0.104, 0],
  front: 0.127,
  back: 0.12,
  up: 0.117,
  side: 0.097,
  thickness: 0.003,
  rim: [0.11, 0.074, 0.062],
};

/** The plan view's superellipse exponent: 2 an ellipse, more a squarer oval */
const SQUARE = 2.6;

const shellOf = (style: HelmetStyle): Shell =>
  style === 'aero' ? AERO : style === 'classic' ? CAP : ROAD;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The shell's half-length along a direction: longer behind, eased between */
const halfLength = (s: Shell, cosine: number) =>
  s.back + (s.front - s.back) * smooth(-0.35, 0.35, cosine);

/**
 * A point of the shell's outside from its angles round the ear-to-ear
 * axis: `a` from straight ahead (0) over the top (π/2) to straight behind
 * (π), `b` from the middle plane towards the left ear (π/2)
 */
function shellPoint(s: Shell, a: number, b: number, out: THREE.Vector3) {
  const qx = Math.cos(b) * Math.cos(a);
  const qy = Math.cos(b) * Math.sin(a);
  const qz = Math.sin(b);
  // Squarer than an ellipse seen from above, as heads and helmets are:
  // the front corners over the temples filled out
  const flat = Math.hypot(qx, qz);
  const square =
    flat > 1e-6
      ? flat /
        Math.pow(
          Math.pow(Math.abs(qx), SQUARE) + Math.pow(Math.abs(qz), SQUARE),
          1 / SQUARE,
        )
      : 1;
  let x = s.c[0] + halfLength(s, qx) * qx * square;
  let y = s.c[1] + s.up * qy;
  // The aero tail: the back of the shell drawn down and out a little
  if (s === AERO && qx < 0) {
    const tail = qx * qx * Math.max(0, 1 - Math.abs(qz) * 1.6);
    x -= 0.02 * tail;
    y -= 0.03 * tail * Math.max(0, qy + 0.2);
  }
  return out.set(x, y, s.side * qz * square);
}

/** The rim's height at a point, from its angle round the head seen from above */
function rimHeight(s: Shell, x: number, z: number) {
  const angle = Math.atan2(z, x - s.c[0]);
  const ahead = Math.cos(angle);
  const [front, side, back] = s.rim;
  return ahead >= 0
    ? side + (front - side) * ahead * ahead
    : side + (back - side) * Math.pow(-ahead, 1.4);
}

/** Roughly how far outside the shell a point is (negative inside) */
function shellDistance(s: Shell, x: number, y: number, z: number) {
  const dx = x - s.c[0];
  const dy = y - s.c[1];
  const length = Math.hypot(dx, dy, z) || 1;
  const rx = halfLength(s, dx / length);
  const hx = Math.abs(dx / rx);
  const hz = Math.abs(z / s.side);
  const plan = Math.pow(
    Math.pow(hx, SQUARE) + Math.pow(hz, SQUARE),
    1 / SQUARE,
  );
  const q = Math.hypot(plan, dy / s.up);
  return (q - 1) * Math.min(rx, s.up, s.side);
}

/**
 * The volume a helmet takes: hair stops at it. Above the rim, hair stays
 * inside the shell's inner face (it shows through the vents, as hair does);
 * below the rim it falls free.
 */
export function helmetVolume(style: HelmetStyle, k: number): Primitive | null {
  if (style === 'none') return null;
  const s = shellOf(style);
  // Under the liner too, which sits 4 mm inside the shell
  const inset = s.thickness + 0.0075;
  return {
    centre: [s.c[0] * k, s.c[1] * k, 0],
    radius: 0.26 * k,
    distance: (x, y, z) => {
      const ux = x / k;
      const uy = y / k;
      const uz = z / k;
      const aboveRim = rimHeight(s, ux, uz) - uy;
      return Math.max(aboveRim, -(shellDistance(s, ux, uy, uz) + inset)) * k;
    },
  };
}

// Cutting surfaces --------------------------------------------------------------

/** A point of a parametric surface: its parameters, kept to evaluate it again */
type Param = [number, number];

/**
 * Splits a polygon (in parameter space) along the zero of `field`: the part
 * where the field is positive and the part where it is negative. Crossings
 * are found on the surface itself (a few bisections of the field), so a
 * cut follows its curve to a fraction of the grid.
 */
function split(
  polygon: Param[],
  field: (p: Param) => number,
): { inside: Param[]; outside: Param[]; cut: [Param, Param] | null } {
  const values = polygon.map(field);
  const inside: Param[] = [];
  const outside: Param[] = [];
  const crossings: Param[] = [];
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const va = values[i];
    const vb = values[(i + 1) % polygon.length];
    if (va >= 0) inside.push(a);
    else outside.push(a);
    if (va >= 0 !== vb >= 0) {
      let lo = 0;
      let hi = 1;
      let t = va / (va - vb);
      for (let n = 0; n < 6; n += 1) {
        const p: Param = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const v = field(p);
        if (v >= 0 === va >= 0) lo = t;
        else hi = t;
        t = (lo + hi) / 2;
      }
      const p: Param = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      inside.push(p);
      outside.push(p);
      crossings.push(p);
    }
  }
  return {
    inside: inside.length >= 3 ? inside : [],
    outside: outside.length >= 3 ? outside : [],
    cut: crossings.length === 2 ? [crossings[0], crossings[1]] : null,
  };
}

/** Triangles, normals and regions, gathered as they are made */
class Builder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly regions: number[] = [];
  readonly colours: number[] = [];

  vertex(p: THREE.Vector3, n: THREE.Vector3, region: number, shade = 1) {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.regions.push(
      region === 1 ? 1 : 0,
      region === 2 ? 1 : 0,
      region === 3 ? 1 : 0,
      region === 4 ? 1 : 0,
    );
    this.colours.push(shade, shade, shade);
  }

  /** Appends another geometry (indexed or not) as one region */
  add(geometry: THREE.BufferGeometry, region: number) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 1)
      this.vertex(
        a.fromBufferAttribute(p, i),
        b.fromBufferAttribute(n, i),
        region,
      );
  }

  build(scale: number) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(this.positions, 3),
    );
    geometry.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(this.normals, 3),
    );
    geometry.setAttribute(
      'region',
      new THREE.Float32BufferAttribute(this.regions, 4),
    );
    geometry.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(this.colours, 3),
    );
    geometry.scale(scale, scale, scale);
    return geometry;
  }
}

interface Surface {
  /** The outside point and its outward normal at a parameter */
  at(p: Param, point: THREE.Vector3, normal: THREE.Vector3): void;
  /** How thick the sheet is */
  thickness: number;
}

/**
 * A sheet with a thickness, cut out of a parametric surface: every grid
 * cell split along `keep` (cut away where negative), the kept part laid
 * on the outside and the inside, a wall along every cut. `region` says
 * which region a kept piece of the outside is (by its middle); the inside
 * and the walls are `innerRegion` and `wallRegion`.
 */
function cutSheet(
  builder: Builder,
  surface: Surface,
  grid: { u: [number, number, number]; v: [number, number, number] },
  keep: (p: Param) => number,
  regions: {
    /** Only the outside: no inside, no walls (a sheet seen from one side) */
    single?: boolean;
    outer: (p: Param) => number;
    /** A line the outside's colour changes along, cut crisp */
    band?: (p: Param) => number;
    inner: number;
    wall: (p: Param) => number;
  },
) {
  const [u0, u1, nu] = grid.u;
  const [v0, v1, nv] = grid.v;
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const cache = new Map<string, { p: THREE.Vector3; n: THREE.Vector3 }>();
  const evaluate = (q: Param) => {
    const key = `${q[0].toFixed(7)},${q[1].toFixed(7)}`;
    let hit = cache.get(key);
    if (!hit) {
      surface.at(q, point, normal);
      hit = { p: point.clone(), n: normal.clone() };
      cache.set(key, hit);
    }
    return hit;
  };
  const inner = new THREE.Vector3();
  const flipped = new THREE.Vector3();
  const face = (polygon: Param[], outside: boolean, region: number) => {
    for (let i = 1; i + 1 < polygon.length; i += 1) {
      const tri = outside
        ? [polygon[0], polygon[i], polygon[i + 1]]
        : [polygon[0], polygon[i + 1], polygon[i]];
      for (const q of tri) {
        const { p, n } = evaluate(q);
        if (outside) builder.vertex(p, n, region);
        else {
          inner.copy(p).addScaledVector(n, -surface.thickness);
          builder.vertex(inner, flipped.copy(n).negate(), region);
        }
      }
    }
  };
  // Walls: smooth across segments by averaging their normals at shared ends
  const walls: { a: Param; b: Param; away: Param; region: number }[] = [];
  const du = (u1 - u0) / nu;
  const dv = (v1 - v0) / nv;
  for (let j = 0; j < nv; j += 1)
    for (let i = 0; i < nu; i += 1) {
      const a: Param = [u0 + i * du, v0 + j * dv];
      const b: Param = [a[0] + du, a[1]];
      const c: Param = [a[0] + du, a[1] + dv];
      const d: Param = [a[0], a[1] + dv];
      for (const tri of [
        [a, b, c],
        [a, c, d],
      ] as Param[][]) {
        const { inside, cut, outside } = split(tri, keep);
        if (!inside.length) continue;
        if (cut && !regions.single) {
          // The side the hole is on, to turn the wall towards it
          const away: Param = [
            outside.reduce((s, q) => s + q[0], 0) / outside.length,
            outside.reduce((s, q) => s + q[1], 0) / outside.length,
          ];
          const mid: Param = [
            (cut[0][0] + cut[1][0]) / 2,
            (cut[0][1] + cut[1][1]) / 2,
          ];
          walls.push({ a: cut[0], b: cut[1], away, region: regions.wall(mid) });
        }
        const pieces = regions.band
          ? (() => {
              const s = split(inside, regions.band!);
              return [s.inside, s.outside].filter((p) => p.length);
            })()
          : [inside];
        for (const piece of pieces) {
          const mid: Param = [
            piece.reduce((s, q) => s + q[0], 0) / piece.length,
            piece.reduce((s, q) => s + q[1], 0) / piece.length,
          ];
          face(piece, true, regions.outer(mid));
          if (!regions.single) face(piece, false, regions.inner);
        }
      }
    }
  const wallNormals = new Map<string, THREE.Vector3>();
  const key = (q: Param) => `${q[0].toFixed(5)},${q[1].toFixed(5)}`;
  const across = walls.map(({ a, b, away }) => {
    const A = evaluate(a);
    const B = evaluate(b);
    const n = A.n.clone().add(B.n).normalize();
    const w = new THREE.Vector3().subVectors(B.p, A.p).cross(n).normalize();
    const toward = evaluate(away)
      .p.clone()
      .sub(A.p.clone().add(B.p).multiplyScalar(0.5));
    if (w.dot(toward) < 0) w.negate();
    for (const q of [a, b]) {
      const k = key(q);
      wallNormals.set(k, (wallNormals.get(k) ?? new THREE.Vector3()).add(w));
    }
    return w;
  });
  walls.forEach(({ a, b, region }, i) => {
    const A = evaluate(a);
    const B = evaluate(b);
    const na = (wallNormals.get(key(a)) ?? across[i]).clone().normalize();
    const nb = (wallNormals.get(key(b)) ?? across[i]).clone().normalize();
    const Ai = A.p.clone().addScaledVector(A.n, -surface.thickness);
    const Bi = B.p.clone().addScaledVector(B.n, -surface.thickness);
    // Wound to face the hole
    const quad = new THREE.Vector3()
      .subVectors(B.p, A.p)
      .cross(new THREE.Vector3().subVectors(Ai, A.p));
    const flip = quad.dot(across[i]) < 0;
    const verts: [THREE.Vector3, THREE.Vector3][] = flip
      ? [
          [A.p, na],
          [Ai, na],
          [B.p, nb],
          [B.p, nb],
          [Ai, na],
          [Bi, nb],
        ]
      : [
          [A.p, na],
          [B.p, nb],
          [Ai, na],
          [B.p, nb],
          [Bi, nb],
          [Ai, na],
        ];
    for (const [p, n] of verts) builder.vertex(p, n, region);
  });
}

// Sweeps ------------------------------------------------------------------------

/**
 * A band swept along a path: a rounded rectangle `width` across (along
 * `side`, given per point) and `depth` thick, its ends closed. Straps,
 * frames, arms.
 */
function sweep(
  path: THREE.Vector3[],
  side: (i: number, tangent: THREE.Vector3) => THREE.Vector3,
  width: (t: number) => number,
  depth: (t: number) => number,
  segments = 12,
): THREE.BufferGeometry {
  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i < path.length; i += 1) {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(path.length - 1, i + 1)];
    const tangent = new THREE.Vector3().subVectors(b, a).normalize();
    const across = side(i, tangent).clone();
    across.addScaledVector(tangent, -across.dot(tangent)).normalize();
    const up = new THREE.Vector3().crossVectors(tangent, across).normalize();
    const t = i / (path.length - 1);
    const w = width(t) / 2;
    const d = depth(t) / 2;
    const ring: THREE.Vector3[] = [];
    for (let s = 0; s < segments; s += 1) {
      const angle = (s / segments) * Math.PI * 2;
      // A superellipse: flat faces, rounded edges
      const c = Math.cos(angle);
      const sn = Math.sin(angle);
      const x = Math.sign(c) * Math.pow(Math.abs(c), 0.45) * w;
      const y = Math.sign(sn) * Math.pow(Math.abs(sn), 0.45) * d;
      ring.push(
        path[i].clone().addScaledVector(across, x).addScaledVector(up, y),
      );
    }
    rings.push(ring);
  }
  const positions: number[] = [];
  const index: number[] = [];
  for (const ring of rings) for (const p of ring) positions.push(p.x, p.y, p.z);
  const n = segments;
  for (let i = 0; i + 1 < rings.length; i += 1)
    for (let s = 0; s < n; s += 1) {
      const a = i * n + s;
      const b = i * n + ((s + 1) % n);
      const c = (i + 1) * n + ((s + 1) % n);
      const d = (i + 1) * n + s;
      index.push(a, b, c, a, c, d);
    }
  // End caps
  for (const [i, flip] of [
    [0, true],
    [rings.length - 1, false],
  ] as const) {
    const centre = rings[i]
      .reduce((s, p) => s.add(p), new THREE.Vector3())
      .divideScalar(n);
    const at = positions.length / 3;
    positions.push(centre.x, centre.y, centre.z);
    for (let s = 0; s < n; s += 1) {
      const a = i * n + s;
      const b = i * n + ((s + 1) % n);
      if (flip) index.push(at, b, a);
      else index.push(at, a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A smooth path through points, `count` samples */
function curve(points: THREE.Vector3[], count: number) {
  return new THREE.CatmullRomCurve3(points, false, 'centripetal').getPoints(
    count,
  );
}

/** Pushes path points out of the head until they stand `clear` off its skin */
function clearOf(head: HeadField, points: THREE.Vector3[], clear: number) {
  const e = 0.0015;
  return points.map((p) => {
    const q = p.clone();
    for (let n = 0; n < 24; n += 1) {
      const d = head(q.x, q.y, q.z);
      if (d >= clear) break;
      const g = new THREE.Vector3(
        head(q.x + e, q.y, q.z) - head(q.x - e, q.y, q.z),
        head(q.x, q.y + e, q.z) - head(q.x, q.y - e, q.z),
        head(q.x, q.y, q.z + e) - head(q.x, q.y, q.z - e),
      ).normalize();
      q.addScaledVector(g, clear - d + 0.0003);
    }
    return q;
  });
}

/** The head's outward normal at a point */
function headNormal(head: HeadField, p: THREE.Vector3) {
  const e = 0.002;
  return new THREE.Vector3(
    head(p.x + e, p.y, p.z) - head(p.x - e, p.y, p.z),
    head(p.x, p.y + e, p.z) - head(p.x, p.y - e, p.z),
    head(p.x, p.y, p.z + e) - head(p.x, p.y, p.z - e),
  ).normalize();
}

/** A rounded box, its long axis along `along`, its face towards `facing` */
function pod(
  centre: THREE.Vector3,
  size: Vec3,
  along: THREE.Vector3,
  facing: THREE.Vector3,
) {
  const g = new THREE.SphereGeometry(1, 16, 10);
  const p = g.getAttribute('position');
  // Squarer than a sphere: a rounded box
  for (let i = 0; i < p.count; i += 1) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    const f = (c: number) => Math.sign(c) * Math.pow(Math.abs(c), 0.55);
    p.setXYZ(i, f(v.x) * size[0], f(v.y) * size[1], f(v.z) * size[2]);
  }
  const x = along.clone().normalize();
  const z = facing.clone().addScaledVector(x, -facing.dot(x)).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(centre));
  g.computeVertexNormals();
  return g;
}

// Helmets -----------------------------------------------------------------------

/** A vent: a slot along the shell at the side angle `b`, from `a0` to `a1` */
interface Vent {
  b: number;
  a0: number;
  a1: number;
  /** Half its width, m */
  half: number;
  /** How far the slot fans out towards the ears as it runs back, rad */
  fan?: number;
}

/**
 * The road helmet's vents, as on a Synthe: long slots raked back over the
 * top in rows, broad ribs between them, a wide port over the brow and
 * exhausts at the back
 */
const ROAD_VENTS: Vent[] = [
  ...[1, -1].flatMap((side) => [
    // Over the brow, the two big intakes either side of the centre rib
    { b: side * 0.16, a0: 0.4, a1: 1.0, half: 0.0135, fan: side * 0.04 },
    { b: side * 0.18, a0: 1.2, a1: 2.02, half: 0.0135, fan: side * 0.06 },
    { b: side * 0.22, a0: 2.24, a1: 2.98, half: 0.012, fan: side * 0.08 },
    { b: side * 0.52, a0: 0.46, a1: 1.12, half: 0.0125, fan: side * 0.05 },
    { b: side * 0.57, a0: 1.34, a1: 2.18, half: 0.0125, fan: side * 0.07 },
    { b: side * 0.64, a0: 2.4, a1: 3.02, half: 0.011, fan: side * 0.06 },
    { b: side * 0.93, a0: 0.75, a1: 1.45, half: 0.0085, fan: side * 0.04 },
    { b: side * 0.97, a0: 1.68, a1: 2.38, half: 0.0085, fan: side * 0.03 },
  ]),
];

/** The aero helmet: two intakes at the brow, two exhausts low at the back */
const AERO_VENTS: Vent[] = [1, -1].flatMap((side) => [
  { b: side * 0.22, a0: 0.42, a1: 0.82, half: 0.012, fan: side * 0.05 },
  { b: side * 0.55, a0: 0.6, a1: 0.95, half: 0.0085, fan: side * 0.04 },
  // Exhausts high on the back, where the air leaves the tail
  { b: side * 0.24, a0: 2.55, a1: 2.98, half: 0.011, fan: side * 0.06 },
]);

/** How far a parameter point is from a vent's slot, m: negative inside it */
function ventField(vents: Vent[], s: Shell) {
  const scale = (s.up + s.side) / 2;
  return ([a, b]: Param) => {
    let d = Infinity;
    for (const v of vents) {
      // Along the slot in metres round the shell, across it likewise
      const t = Math.min(1, Math.max(0, (a - v.a0) / (v.a1 - v.a0)));
      const centre = v.b + (v.fan ?? 0) * t;
      const ring = Math.cos(centre) * scale;
      const along = (a - Math.min(v.a1, Math.max(v.a0, a))) * ring;
      const acrossM = (b - centre) * scale;
      // Rounded ends, a little narrower at the front of each slot
      const half =
        v.half * (0.82 + 0.18 * Math.sin(Math.PI * Math.min(1, t * 1.6)));
      d = Math.min(d, Math.hypot(along, acrossM) - half);
    }
    return d;
  };
}

/** The retention cradle: a band round the back of the head, its dial behind */
function cradle(builder: Builder, s: Shell, head: HeadField) {
  const y = s.rim[2] - 0.012;
  const ring: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i += 1) {
    const t = -1 + (2 * i) / 16;
    const angle = Math.PI + t * 1.25;
    ring.push(
      new THREE.Vector3(
        Math.cos(angle) * 0.11 - 0.005,
        y + Math.abs(t) * 0.022,
        Math.sin(angle) * 0.09,
      ),
    );
  }
  const path = clearOf(head, curve(ring, 40), 0.004);
  builder.add(
    sweep(
      path,
      (i) => headNormal(head, path[i]),
      () => 0.0045,
      () => 0.012,
    ),
    HELMET_REGION.strap,
  );
  const back = path[Math.floor(path.length / 2)];
  const dial = new THREE.CylinderGeometry(0.016, 0.017, 0.011, 28);
  dial.rotateZ(Math.PI / 2);
  dial.translate(back.x - 0.009, back.y, back.z);
  builder.add(dial, HELMET_REGION.strap);
  const ring2 = new THREE.TorusGeometry(0.0125, 0.0018, 6, 28);
  ring2.rotateY(Math.PI / 2);
  ring2.translate(back.x - 0.0148, back.y, back.z);
  builder.add(ring2, HELMET_REGION.accent);
}

/**
 * The straps: on each side one from the rim before the ear and one from
 * behind it, joined under the ear by a divider, then down along the jaw to
 * the buckle under the chin. Flat webbing, kept a few millimetres off the
 * skin.
 */
function straps(builder: Builder, s: Shell, head: HeadField) {
  const chin = clearOf(head, [new THREE.Vector3(0.05, -0.045, 0)], 0.006)[0];
  for (const side of [1, -1]) {
    const junction = clearOf(
      head,
      [new THREE.Vector3(0.005, 0.022, side * 0.08)],
      0.004,
    )[0];
    const front = new THREE.Vector3(
      0.06,
      rimHeight(s, 0.06, side * 0.09) + 0.004,
      side * 0.088,
    );
    const behind = new THREE.Vector3(
      -0.07,
      rimHeight(s, -0.07, side * 0.085) + 0.004,
      side * 0.084,
    );
    const legs = [
      [front, new THREE.Vector3(0.035, 0.06, side * 0.09), junction],
      [behind, new THREE.Vector3(-0.035, 0.045, side * 0.09), junction],
      [
        junction,
        new THREE.Vector3(0.035, -0.012, side * 0.064),
        chin.clone().setZ(side * 0.012),
      ],
    ];
    for (const leg of legs) {
      const path = clearOf(head, curve(leg, 30), 0.003);
      builder.add(
        sweep(
          path,
          (i, tangent) =>
            new THREE.Vector3().crossVectors(
              headNormal(head, path[i]),
              tangent,
            ),
          () => 0.013,
          () => 0.0016,
          10,
        ),
        HELMET_REGION.strap,
      );
    }
    // The divider where the straps meet
    builder.add(
      pod(
        junction,
        [0.009, 0.012, 0.0035],
        new THREE.Vector3(0.3, -1, 0),
        headNormal(head, junction),
      ),
      HELMET_REGION.strap,
    );
  }
  builder.add(
    pod(
      chin,
      [0.016, 0.009, 0.006],
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0.3, -1, 0),
    ),
    HELMET_REGION.strap,
  );
}

/** The cap's peak: short, stiff, flicked up, its underside in the accent */
function peak(builder: Builder, s: Shell) {
  const surface: Surface = {
    thickness: 0.0045,
    at: ([u, v], point, normal) => {
      const angle = v;
      const base = new THREE.Vector3(
        s.c[0] + s.front * Math.cos(angle) * 0.985,
        rimHeight(
          s,
          s.c[0] + s.front * Math.cos(angle),
          s.side * Math.sin(angle),
        ) + 0.001,
        s.side * Math.sin(angle) * 0.985,
      );
      const outward = new THREE.Vector3(
        Math.cos(angle),
        0,
        Math.sin(angle) * 0.8,
      ).normalize();
      const tilt = 0.42;
      const dir = outward
        .clone()
        .multiplyScalar(Math.cos(tilt))
        .add(new THREE.Vector3(0, Math.sin(tilt), 0));
      const length =
        0.048 * Math.pow(Math.cos((angle / 1.0) * (Math.PI / 2) * 0.98), 0.7);
      point.copy(base).addScaledVector(dir, u * length);
      // The peak's top faces up and back
      const sideways = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle));
      normal.crossVectors(dir, sideways).normalize();
      if (normal.y < 0) normal.negate();
    },
  };
  cutSheet(
    builder,
    surface,
    { u: [-0.06, 1.06, 12], v: [-1.04, 1.04, 44] },
    // Cut inside the grid on every side: the peak's edges get their walls
    ([u, v]) => Math.min(u + 0.02, 1 - u, 0.97 - Math.abs(v)),
    {
      outer: () => HELMET_REGION.shell,
      inner: HELMET_REGION.accent,
      wall: () => HELMET_REGION.accent,
    },
  );
}

/**
 * A helmet's mesh, with the regions its shader colours: the shell, the
 * accent (a band low on the road helmet's sides, the dial's ring, the
 * cap's peak underneath), the foam inside, the straps. `head` keeps the
 * straps and the cradle off the face.
 */
export function helmetGeometry(
  style: HelmetStyle,
  k: number,
  headScaled?: HeadField,
): THREE.BufferGeometry | null {
  if (style === 'none') return null;
  const s = shellOf(style);
  // Built for a k = 1 head, scaled at the end
  const head: HeadField = headScaled
    ? (x, y, z) => headScaled(x * k, y * k, z * k) / k
    : (() => {
        const c = cranium(1);
        return (x, y, z) =>
          (Math.hypot(
            (x - c.c[0]) / c.r[0],
            (y - c.c[1]) / c.r[1],
            z / c.r[2],
          ) -
            1) *
          0.09;
      })();
  const builder = new Builder();
  const vents =
    style === 'aero' ? AERO_VENTS : style === 'road' ? ROAD_VENTS : [];
  const vent = ventField(vents, s);
  const point = new THREE.Vector3();
  const e = 1e-4;
  const pa = new THREE.Vector3();
  const pb = new THREE.Vector3();
  const surface: Surface = {
    thickness: s.thickness,
    at: ([a, b], out, normal) => {
      shellPoint(s, a, b, out);
      shellPoint(s, a + e, b, pa).sub(shellPoint(s, a - e, b, point));
      shellPoint(s, a, b + e, pb).sub(shellPoint(s, a, b - e, point));
      normal.crossVectors(pb, pa).normalize();
      shellPoint(s, a, b, point);
      if (normal.dot(point.clone().sub(new THREE.Vector3(...s.c))) < 0)
        normal.negate();
    },
  };
  const rimField = ([a, b]: Param) => {
    shellPoint(s, a, b, point);
    return point.y - rimHeight(s, point.x, point.z);
  };
  const keep = (p: Param) => Math.min(rimField(p), vent(p));
  const band = style === 'road' ? 0.014 : 0;
  cutSheet(
    builder,
    surface,
    {
      u: [0.0, Math.PI + 0.75, style === 'classic' ? 84 : 112],
      v: [-1.5707, 1.5707, style === 'classic' ? 44 : 54],
    },
    keep,
    {
      outer: (p) =>
        band && rimField(p) < band ? HELMET_REGION.accent : HELMET_REGION.shell,
      band: band ? (p) => rimField(p) - band : undefined,
      inner: HELMET_REGION.foam,
      // The rim shows the shell's edge, the vents the foam under it
      wall: (p) =>
        rimField(p) < vent(p)
          ? band
            ? HELMET_REGION.accent
            : HELMET_REGION.shell
          : HELMET_REGION.foam,
    },
  );
  if (vents.length) {
    // The liner seen down every vent: dark foam a few millimetres under
    // the shell, its channels following the vents
    const depth = s.thickness + 0.004;
    const floor: Surface = {
      thickness: 0.002,
      at: (p, out, normal) => {
        surface.at(p, out, normal);
        out.addScaledVector(normal, -depth);
      },
    };
    cutSheet(
      builder,
      floor,
      { u: [0.0, Math.PI + 0.75, 112], v: [-1.5707, 1.5707, 54] },
      (p) => Math.min(rimField(p), 0.004 - vent(p)),
      {
        single: true,
        outer: () => HELMET_REGION.foam,
        inner: HELMET_REGION.foam,
        wall: () => HELMET_REGION.foam,
      },
    );
  }
  if (style === 'classic') {
    peak(builder, s);
    // Six panels sewn together: a raised seam from the band up to the button
    for (let n = 0; n < 6; n += 1) {
      const azimuth = (n / 6) * Math.PI * 2 + Math.PI / 6;
      const seam: THREE.Vector3[] = [];
      for (let e = Math.PI / 2 - 0.08; e > -0.6; e -= 0.04) {
        const dir = new THREE.Vector3(
          Math.cos(e) * Math.cos(azimuth),
          Math.sin(e),
          Math.cos(e) * Math.sin(azimuth),
        );
        // Out along the direction until the shell's surface
        let lo = 0;
        let hi = 0.3;
        for (let i = 0; i < 30; i += 1) {
          const r = (lo + hi) / 2;
          const q = new THREE.Vector3(...s.c).addScaledVector(dir, r);
          if (shellDistance(s, q.x, q.y, q.z) < 0) lo = r;
          else hi = r;
        }
        const q = new THREE.Vector3(...s.c).addScaledVector(dir, lo + 0.0004);
        if (q.y < rimHeight(s, q.x, q.z) + 0.004) break;
        seam.push(q);
      }
      if (seam.length > 2)
        builder.add(
          sweep(
            curve(seam, 40),
            (i, tangent) =>
              new THREE.Vector3()
                .subVectors(
                  seam[Math.min(i, seam.length - 1)],
                  new THREE.Vector3(...s.c),
                )
                .cross(tangent),
            () => 0.0022,
            () => 0.0014,
            8,
          ),
          HELMET_REGION.shell,
        );
    }
    // The button on the crown
    const button = new THREE.SphereGeometry(
      0.008,
      16,
      8,
      0,
      Math.PI * 2,
      0,
      Math.PI / 2,
    );
    button.scale(1, 0.45, 1);
    shellPoint(s, Math.PI / 2, 0, point);
    button.translate(point.x, point.y - 0.0008, point.z);
    builder.add(button, HELMET_REGION.accent);
  } else {
    cradle(builder, s, head);
    straps(builder, s, head);
  }
  return builder.build(k);
}

// Glasses ------------------------------------------------------------------------

/** A front-view outline: closed polygon in (z, y), the lens inside */
function outlineField(outline: [number, number][]) {
  return ([z, y]: Param) => {
    let inside = false;
    let d = Infinity;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
      const [zi, yi] = outline[i];
      const [zj, yj] = outline[j];
      if (yi > y !== yj > y && z < ((zj - zi) * (y - yi)) / (yj - yi) + zi)
        inside = !inside;
      const ez = zj - zi;
      const ey = yj - yi;
      const t = Math.min(
        1,
        Math.max(0, ((z - zi) * ez + (y - yi) * ey) / (ez * ez + ey * ey || 1)),
      );
      d = Math.min(d, Math.hypot(z - zi - ez * t, y - yi - ey * t));
    }
    return inside ? d : -d;
  };
}

/**
 * A closed smooth outline, mirrored about z = 0: through the top middle,
 * the right half's points (z > 0, top round to bottom), the bottom middle,
 * and the left half back up. Each middle point appears once, so the curve
 * has no knot where the halves meet.
 */
function mirroredOutline(
  top: [number, number],
  half: [number, number][],
  bottom: [number, number],
  samples = 140,
): [number, number][] {
  const points = [
    top,
    ...half,
    bottom,
    ...[...half].reverse().map(([z, y]) => [-z, y] as [number, number]),
  ];
  const c = new THREE.CatmullRomCurve3(
    points.map(([z, y]) => new THREE.Vector3(z, y, 0)),
    true,
    'centripetal',
  );
  return c.getPoints(samples).map((p) => [p.x, p.y] as [number, number]);
}

/**
 * Glasses, fitted to the face: the lens set a centimetre and a half before
 * the bridge of the nose, curved round the face (wrap and shield) or two
 * round lenses in thin rims; the arms back over the ears, clear of the
 * temples. `head` measures the face they sit on.
 */
export function glassesGeometry(
  style: GlassesStyle,
  index: number,
  k: number,
  headScaled?: HeadField,
): { frame: THREE.BufferGeometry; lens: THREE.BufferGeometry } | null {
  if (style === 'none') return null;
  const head: HeadField = headScaled
    ? (x, y, z) => headScaled(x * k, y * k, z * k) / k
    : () => 1;
  const eye = eyes(index, 1);
  const yc = eye.centres[0].y;
  const ez = Math.abs(eye.centres[0].z);
  // The bridge of the nose, where the glasses rest
  let bridge = 0.125;
  if (headScaled)
    for (let x = 0.2; x > 0.05; x -= 0.0005)
      if (head(x, yc - 0.004, 0) < 0) {
        bridge = x;
        break;
      }
  const frame = new Builder();
  const lens = new Builder();
  const temples: THREE.Vector3[] = [];

  if (style === 'round') {
    const r = 0.0205;
    for (const side of [1, -1]) {
      const centre = new THREE.Vector3(
        bridge + 0.004,
        yc + 0.002,
        side * (ez + 0.002),
      );
      // The rim turned a touch to follow the face
      const turn = new THREE.Matrix4().makeRotationY(-side * 0.12);
      const rim = new THREE.TorusGeometry(r, 0.0016, 10, 64);
      rim
        .rotateY(Math.PI / 2)
        .applyMatrix4(turn)
        .translate(centre.x, centre.y, centre.z);
      frame.add(rim, 0);
      const disc = new THREE.SphereGeometry(
        r * 3.2,
        48,
        8,
        0,
        Math.PI * 2,
        0,
        0.32,
      );
      // A shallow dome: the lens bulging forward
      disc.rotateZ(-Math.PI / 2).translate(-r * 3.2 * Math.cos(0.32), 0, 0);
      disc.applyMatrix4(turn).translate(centre.x, centre.y, centre.z);
      lens.add(disc, 0);
      const back = disc.clone().translate(-0.0012, 0, 0);
      const index2 = back.index;
      if (index2) {
        const a = index2.array as Uint16Array | Uint32Array;
        for (let i = 0; i < a.length; i += 3)
          [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]];
      }
      back.computeVertexNormals();
      lens.add(back, 0);
      temples.push(
        new THREE.Vector3(
          centre.x - 0.006,
          centre.y + 0.006,
          side * (ez + r + 0.0015),
        ),
      );
    }
    // The bridge, arched over the nose
    const arch = curve(
      [
        new THREE.Vector3(bridge + 0.004, yc + 0.009, ez - r + 0.003),
        new THREE.Vector3(bridge + 0.008, yc + 0.013, 0),
        new THREE.Vector3(bridge + 0.004, yc + 0.009, -(ez - r + 0.003)),
      ],
      20,
    );
    frame.add(
      sweep(
        arch,
        () => new THREE.Vector3(0, 1, 0),
        () => 0.0028,
        () => 0.0028,
        8,
      ),
      0,
    );
  } else {
    const shield = style === 'shield';
    // The lens: a toric sheet curved round the face, cut to its outline
    const reach = shield ? 0.077 : 0.072;
    const top = yc + (shield ? 0.028 : 0.022);
    const drop = yc - (shield ? 0.03 : 0.024);
    const half: [number, number][] = [
      [reach * 0.5, top + 0.001],
      [reach * 0.92, top - 0.002],
      [reach, top - 0.012],
      [reach * 0.94, drop + 0.012],
      [ez + 0.012, drop - 0.002],
      [ez - 0.008, drop + 0.001],
      // The nose cut-out
      [0.014, yc - 0.012],
      [0.0075, yc - 0.004],
    ];
    const outline = mirroredOutline([0, top + 0.002], half, [0, yc - 0.001]);
    const field = outlineField(outline);
    const front = bridge + 0.014;
    const curveH = shield ? 0.095 : 0.088;
    const curveV = 0.28;
    // Pushed out until no point of its back comes within 5 mm of the face
    let lift = 0;
    const lensAt = (z: number, y: number, out: THREE.Vector3) =>
      out.set(
        front +
          lift -
          (z * z) / (2 * curveH) -
          ((y - yc) * (y - yc)) / (2 * curveV),
        y,
        z,
      );
    for (let tries = 0; tries < 20; tries += 1) {
      let closest = Infinity;
      const p = new THREE.Vector3();
      for (const [z, y] of outline)
        closest = Math.min(
          closest,
          head(lensAt(z * 0.98, y, p).x - 0.002, y, z * 0.98),
        );
      for (let z = -reach; z <= reach; z += 0.01)
        for (let y = drop; y <= top; y += 0.008)
          if (field([z, y]) > 0)
            closest = Math.min(closest, head(lensAt(z, y, p).x - 0.002, y, z));
      if (closest >= 0.005) break;
      lift += 0.002;
    }
    const surface: Surface = {
      thickness: 0.0018,
      at: ([z, y], out, normal) => {
        lensAt(z, y, out);
        normal.set(1, (y - yc) / curveV, z / curveH).normalize();
      },
    };
    cutSheet(
      lens,
      surface,
      {
        u: [-reach - 0.004, reach + 0.004, 96],
        v: [drop - 0.006, top + 0.006, 30],
      },
      field,
      {
        outer: () => 0,
        inner: 0,
        wall: () => 0,
      },
    );
    // Shaded darker at the top, as gradient lenses are
    const pos = lens.positions;
    for (let i = 0; i < pos.length / 3; i += 1) {
      const t = smooth(drop, top, pos[i * 3 + 1]);
      const shade = 1 - 0.45 * t;
      lens.colours[i * 3] =
        lens.colours[i * 3 + 1] =
        lens.colours[i * 3 + 2] =
          shade;
    }
    // The frame: a brow bar along the lens's top edge; on the wrap, a thin
    // rim right round
    const p = new THREE.Vector3();
    const topEdge = outline
      .filter(([, y]) => y > top - 0.016)
      .sort((a, b) => a[0] - b[0])
      .map(([z, y]) =>
        lensAt(z, y + (shield ? 0.0018 : 0.0012), p)
          .clone()
          .add(new THREE.Vector3(0.0012, 0, 0)),
      );
    const bar = curve(topEdge, 80);
    frame.add(
      sweep(
        bar,
        () => new THREE.Vector3(0, 1, 0),
        (t) =>
          (shield ? 0.0065 : 0.0052) * (0.75 + 0.25 * Math.sin(Math.PI * t)),
        () => 0.0034,
        12,
      ),
      0,
    );
    if (!shield) {
      // A half rim under each eye: the Shimano's thin lower frame
      for (const side of [1, -1]) {
        const lower = outline
          .filter(
            ([z, y]) =>
              Math.sign(z) === side && y < top - 0.014 && Math.abs(z) > 0.012,
          )
          .sort((a, b) => side * (a[0] - b[0]))
          .map(([z, y]) =>
            lensAt(z, y, p)
              .clone()
              .add(new THREE.Vector3(0.0009, 0, 0)),
          );
        frame.add(
          sweep(
            curve(lower, 50),
            () => new THREE.Vector3(1, 0, 0),
            () => 0.0016,
            () => 0.0024,
            8,
          ),
          0,
        );
      }
    }
    // Nose pads, resting on the bridge
    for (const side of [1, -1]) {
      const at = new THREE.Vector3(bridge + 0.0015, yc - 0.006, side * 0.0085);
      const pad = new THREE.SphereGeometry(1, 14, 10);
      pad
        .scale(0.003, 0.007, 0.0035)
        .rotateX(side * 0.35)
        .translate(at.x, at.y, at.z);
      // Clear rubber: they take the lens's tint, not the frame's colour
      lens.add(pad, 0);
    }
    for (const side of [1, -1])
      temples.push(
        lensAt(side * reach * 0.985, top - 0.006, p)
          .clone()
          .add(new THREE.Vector3(-0.002, 0, 0)),
      );
  }

  // The arms: back along the temples, over the ears, a little curve behind
  for (const start of temples) {
    const side = Math.sign(start.z);
    const raw = [
      start,
      new THREE.Vector3(start.x - 0.03, yc + 0.012, side * 0.084),
      new THREE.Vector3(0.03, yc + 0.006, side * 0.093),
      new THREE.Vector3(-0.012, yc - 0.002, side * 0.097),
      new THREE.Vector3(-0.034, yc - 0.022, side * 0.093),
    ];
    const path = clearOf(head, curve(raw, 40), 0.0035);
    frame.add(
      sweep(
        path,
        () => new THREE.Vector3(0, 1, 0),
        (t) => (style === 'round' ? 0.003 : 0.0068 - 0.003 * t),
        () => (style === 'round' ? 0.0026 : 0.0028),
        10,
      ),
      0,
    );
  }
  return { frame: frame.build(k), lens: lens.build(k) };
}
