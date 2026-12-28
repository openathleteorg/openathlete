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
  /** How far the crown's highest point sits forward: the top falls away behind */
  slope: number;
  /** The back drawn out into a tail: how far, m, and how much it drops */
  tail: [number, number];
  /** How bluntly the tail ends: 2 round, more a cut-off (Kamm) tail */
  blunt: number;
  /** The lower edge at the back flared out over the nape, m */
  kick: number;
  /** The sides drawn in towards the rim, as a fraction: no mushroom */
  tuck: number;
  /** How deep soft cloth folds, m: none on a hard shell */
  folds?: number;
}

/**
 * A road helmet, as the current pro ones (MET Trenta, Giro Synthe,
 * Specialized Prevail): long and low, its crown highest over the brow and
 * falling away behind, its lower edge flicked out over the nape
 */
const ROAD: Shell = {
  c: [-0.012, 0.1, 0],
  front: 0.152,
  back: 0.132,
  up: 0.138,
  side: 0.111,
  thickness: 0.016,
  rim: [0.122, 0.102, 0.058],
  slope: 0.2,
  tail: [0.01, 0.01],
  blunt: 2,
  kick: 0.006,
  tuck: 0.035,
};

/**
 * An aero helmet (Kask Utopia, Giro Aerohead, Specialized Evade): smooth
 * and full, drawn out into a short tail cut off square
 */
const AERO: Shell = {
  c: [-0.024, 0.098, 0],
  front: 0.16,
  back: 0.176,
  up: 0.127,
  side: 0.111,
  thickness: 0.015,
  rim: [0.118, 0.098, 0.074],
  // The crown well forward, the top running back down into the tail
  slope: 0.34,
  tail: [0.042, 0.034],
  blunt: 5.4,
  kick: 0.002,
  tuck: 0.03,
};

/** A cotton cap: close round the cranium, low over the forehead */
const CAP: Shell = {
  c: [-0.006, 0.104, 0],
  front: 0.127,
  back: 0.115,
  up: 0.103,
  side: 0.097,
  thickness: 0.003,
  // (Its band passes over the ears, and over the glasses' arms)
  rim: [0.11, 0.098, 0.062],
  slope: 0.05,
  tail: [0, 0],
  blunt: 2,
  // (Gathered in over the nape)
  kick: -0.021,
  tuck: 0.04,
  folds: 0.0006,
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
  const behind = Math.max(0, -qx);
  // A tail ends blunter than an ellipse: the back flattened to a face
  const blunt =
    behind > 0 && s.blunt > 2
      ? Math.pow(
          Math.pow(behind, s.blunt) + Math.pow(Math.hypot(qy, qz), s.blunt),
          -1 / s.blunt,
        ) *
          Math.hypot(behind, qy, qz) *
          smooth(0, 0.5, behind) +
        (1 - smooth(0, 0.5, behind))
      : 1;
  let x = s.c[0] + halfLength(s, qx) * qx * square * blunt;
  // The crown falls away behind its highest point, over the brow
  let y = s.c[1] + s.up * qy * (1 - s.slope * behind * Math.max(0, qy));
  let z = s.side * qz * square;
  // The tail: drawn back and down, most along the middle
  const tail = behind * behind * Math.max(0, 1 - Math.abs(qz) * 1.4);
  x -= s.tail[0] * tail;
  y -= s.tail[1] * tail * Math.max(0, qy + 0.2);
  // The lower edge behind flicked out over the nape
  const low = smooth(0.35, -0.25, qy);
  // (cloth is gathered in at its very hem: higher, it is over the skull)
  const edge = s.folds ? smooth(-0.04, -0.4, qy) : low;
  x -= s.kick * edge * behind * behind;
  // The sides drawn in towards the rim: the shell hugs the temples
  const tuck = 1 - s.tuck * low * (1 - 0.6 * behind);
  x = s.c[0] + (x - s.c[0]) * (qx > 0 ? 1 - s.tuck * 0.4 * low : 1);
  z *= tuck;
  if (s.folds) {
    // Slack cloth: broad creases gathering towards the back, none at the hem
    const crease =
      Math.sin(a * 5 + Math.sin(b * 3) * 1.6) *
        Math.cos(b * 2.2 + Math.sin(a * 2)) +
      0.5 * Math.sin(a * 9 - Math.abs(b) * 4);
    const f =
      1 +
      (s.folds / s.side) *
        crease *
        smooth(-0.05, 0.5, qy) *
        smooth(0, 0.7, Math.cos(b)); // (`a` has no meaning over the ears)
    x = s.c[0] + (x - s.c[0]) * f;
    y = s.c[1] + (y - s.c[1]) * f;
    z *= f;
  }
  return out.set(x, y, z);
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

/**
 * The shell's outside, as its distance from the centre along each
 * direction: a table filled from the parametric surface, so the hair is
 * carved to the shell exactly, whatever its tail and its tuck
 */
const RADIUS_TABLES = new Map<Shell, Float32Array>();
const AZIMUTHS = 144;
const ELEVATIONS = 72;

function radiusTable(s: Shell) {
  let table = RADIUS_TABLES.get(s);
  if (table) return table;
  const sum = new Float32Array(AZIMUTHS * ELEVATIONS);
  const count = new Uint16Array(AZIMUTHS * ELEVATIONS);
  const p = new THREE.Vector3();
  for (let i = 0; i <= 720; i += 1)
    for (let j = 0; j <= 360; j += 1) {
      const a = -0.6 + (i / 720) * (Math.PI + 1.4);
      const b = -Math.PI / 2 + (j / 360) * Math.PI;
      shellPoint(s, a, b, p);
      const dx = p.x - s.c[0];
      const dy = p.y - s.c[1];
      const r = Math.hypot(dx, dy, p.z);
      const u = Math.floor(
        ((Math.atan2(p.z, dx) / (2 * Math.PI) + 1) % 1) * AZIMUTHS,
      );
      const v = Math.min(
        ELEVATIONS - 1,
        Math.floor((Math.asin(dy / r) / Math.PI + 0.5) * ELEVATIONS),
      );
      sum[v * AZIMUTHS + u] += r;
      count[v * AZIMUTHS + u] += 1;
    }
  table = new Float32Array(AZIMUTHS * ELEVATIONS);
  for (let n = 0; n < table.length; n += 1)
    table[n] = count[n] ? sum[n] / count[n] : 0;
  // The few cells no sample fell in take their neighbours' mean
  for (let pass = 0; pass < 4; pass += 1)
    for (let v = 0; v < ELEVATIONS; v += 1)
      for (let u = 0; u < AZIMUTHS; u += 1) {
        if (table[v * AZIMUTHS + u]) continue;
        let t = 0;
        let c = 0;
        for (const [du, dv] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const vv = v + dv;
          if (vv < 0 || vv >= ELEVATIONS) continue;
          const r = table[vv * AZIMUTHS + ((u + du + AZIMUTHS) % AZIMUTHS)];
          if (r) {
            t += r;
            c += 1;
          }
        }
        if (c) table[v * AZIMUTHS + u] = t / c;
      }
  RADIUS_TABLES.set(s, table);
  return table;
}

/** Roughly how far outside the shell a point is (negative inside) */
function shellDistance(s: Shell, x: number, y: number, z: number) {
  const table = radiusTable(s);
  const dx = x - s.c[0];
  const dy = y - s.c[1];
  const r = Math.hypot(dx, dy, z) || 1e-6;
  const fu = ((Math.atan2(z, dx) / (2 * Math.PI) + 1) % 1) * AZIMUTHS - 0.5;
  const fv = Math.min(
    ELEVATIONS - 1,
    Math.max(0, (Math.asin(dy / r) / Math.PI + 0.5) * ELEVATIONS - 0.5),
  );
  const u0 = Math.floor(fu);
  const v0 = Math.floor(fv);
  const tu = fu - u0;
  const tv = fv - v0;
  const at = (u: number, v: number) =>
    table[Math.min(ELEVATIONS - 1, v) * AZIMUTHS + ((u + AZIMUTHS) % AZIMUTHS)];
  const radius =
    (at(u0, v0) * (1 - tu) + at(u0 + 1, v0) * tu) * (1 - tv) +
    (at(u0, v0 + 1) * (1 - tu) + at(u0 + 1, v0 + 1) * tu) * tv;
  return r - radius;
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
    radius: 0.27 * k,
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
 * A line the outside's colour changes along, cut crisp; the side where
 * `field` is positive stands `lift` proud of the other, with a step
 * between them, as one shell moulded over another
 */
interface Band {
  field: (p: Param) => number;
  lift: number;
}

/**
 * A coarse grid's lines along one axis: through the marks the cut turns at
 * (the vents' corners), evenly spaced between them. A regular grid as
 * coarse steps over the fins and leaves the shell torn
 */
function fitted([from, to, count]: [number, number, number], marks: number[]) {
  const step = (to - from) / count;
  const kept: number[] = [];
  const inner = marks
    .filter((m) => m > from + step * 0.4 && m < to - step * 0.4)
    .sort((a, b) => a - b);
  for (const m of [from, ...inner, to])
    if (!kept.length || m - kept[kept.length - 1] > step * 0.4) kept.push(m);
  return kept.flatMap((m, i) => {
    if (i + 1 === kept.length) return [m];
    const gap = kept[i + 1] - m;
    const n = Math.max(1, Math.round(gap / step));
    return Array.from({ length: n }, (_, j) => m + (gap * j) / n);
  });
}

/**
 * A sheet with a thickness, cut out of a parametric surface: every grid
 * cell split along `keep` (cut away where negative), the kept part laid
 * on the outside and the inside, a wall along every cut. `region` says
 * which region a kept piece of the outside is (by its middle); the inside
 * and the walls are `innerRegion` and `wallRegion`.
 */
/**
 * How finely the gear's sheets are cut, of their full resolution: set for
 * the length of one helmetGeometry or glassesGeometry call (see `finely`)
 */
let fineness = { u: 1, v: 1 };

/** Built for the world: seen from metres away, never close up */
const isCoarse = () => fineness.u < 0.3;

/** Builds with the sheets cut this finely (1 the source's resolution) */
function finely<T>(f: { u: number; v: number }, build: () => T): T {
  const before = fineness;
  fineness = f;
  try {
    return build();
  } finally {
    fineness = before;
  }
}

function cutSheet(
  builder: Builder,
  surface: Surface,
  fullGrid: { u: [number, number, number]; v: [number, number, number] },
  keep: (p: Param) => number,
  regions: {
    /** Only the outside: no inside, no walls (a sheet seen from one side) */
    single?: boolean;
    /**
     * The inside is against the head or behind a liner: left out when the
     * sheet is cut coarse, for the world, where it is never seen
     */
    hidden?: boolean;
    outer: (p: Param) => number;
    bands?: Band[];
    inner: number;
    wall: (p: Param) => number;
  },
  /** Where a coarse grid's lines should run (see `fitted`) */
  marks?: { u: number[]; v: number[] },
) {
  const grid = {
    u: [
      fullGrid.u[0],
      fullGrid.u[1],
      Math.max(4, Math.round(fullGrid.u[2] * fineness.u)),
    ] as [number, number, number],
    v: [
      fullGrid.v[0],
      fullGrid.v[1],
      Math.max(4, Math.round(fullGrid.v[2] * fineness.v)),
    ] as [number, number, number],
  };
  const lines = (axis: 'u' | 'v') =>
    fitted(grid[axis], marks && isCoarse() ? marks[axis] : []);
  const us = lines('u');
  const vs = lines('v');
  const bands = regions.bands ?? [];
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
  const middle = (polygon: Param[]): Param => [
    polygon.reduce((s, q) => s + q[0], 0) / polygon.length,
    polygon.reduce((s, q) => s + q[1], 0) / polygon.length,
  ];
  const liftAt = (q: Param) =>
    bands.reduce((sum, b) => sum + (b.field(q) >= 0 ? b.lift : 0), 0);
  const lifted = new THREE.Vector3();
  const inner = new THREE.Vector3();
  const flipped = new THREE.Vector3();
  const face = (
    polygon: Param[],
    outside: boolean,
    region: number,
    lift = 0,
  ) => {
    for (let i = 1; i + 1 < polygon.length; i += 1) {
      const tri = outside
        ? [polygon[0], polygon[i], polygon[i + 1]]
        : [polygon[0], polygon[i + 1], polygon[i]];
      for (const q of tri) {
        const { p, n } = evaluate(q);
        if (outside)
          builder.vertex(lifted.copy(p).addScaledVector(n, lift), n, region);
        else {
          inner.copy(p).addScaledVector(n, -surface.thickness);
          builder.vertex(inner, flipped.copy(n).negate(), region);
        }
      }
    }
  };
  // The steps between bands: a strip from the lower side's edge up to the
  // higher's, facing the lower side
  const step = (
    a: Param,
    b: Param,
    low: number,
    high: number,
    toward: Param,
    region: number,
  ) => {
    const A = evaluate(a);
    const B = evaluate(b);
    const n = new THREE.Vector3()
      .subVectors(evaluate(toward).p, A.p.clone().add(B.p).multiplyScalar(0.5))
      .normalize();
    if (high === low) return;
    const al = A.p.clone().addScaledVector(A.n, low);
    const ah = A.p.clone().addScaledVector(A.n, high);
    const bl = B.p.clone().addScaledVector(B.n, low);
    const bh = B.p.clone().addScaledVector(B.n, high);
    const facing = new THREE.Vector3()
      .subVectors(bl, al)
      .cross(new THREE.Vector3().subVectors(ah, al));
    const order: THREE.Vector3[] =
      facing.dot(n) >= 0 ? [al, bl, ah, bl, bh, ah] : [al, ah, bl, bl, ah, bh];
    for (const p of order) builder.vertex(p, n, region);
  };
  // Walls: smooth across segments by averaging their normals at shared ends
  const walls: {
    a: Param;
    b: Param;
    away: Param;
    region: number;
    lift: number;
  }[] = [];
  for (let j = 0; j + 1 < vs.length; j += 1)
    for (let i = 0; i + 1 < us.length; i += 1) {
      const a: Param = [us[i], vs[j]];
      const b: Param = [us[i + 1], vs[j]];
      const c: Param = [us[i + 1], vs[j + 1]];
      const d: Param = [us[i], vs[j + 1]];
      for (const tri of [
        // Mirrored across the middle, so both sides are cut the same
        ...(vs[j] + vs[j + 1] < 0
          ? [
              [a, b, d],
              [b, c, d],
            ]
          : [
              [a, b, c],
              [a, c, d],
            ]),
      ] as Param[][]) {
        const { inside, cut, outside } = split(tri, keep);
        if (!inside.length) continue;
        if (cut && !regions.single) {
          // The side the hole is on, to turn the wall towards it
          const away = middle(outside);
          const mid = middle(cut);
          walls.push({
            a: cut[0],
            b: cut[1],
            away,
            region: regions.wall(mid),
            lift: liftAt(mid),
          });
        }
        // Split by every band, each piece knowing its lift
        let pieces: { polygon: Param[]; lift: number }[] = [
          { polygon: inside, lift: 0 },
        ];
        for (const band of bands) {
          const next: typeof pieces = [];
          for (const piece of pieces) {
            const s = split(piece.polygon, band.field);
            if (s.inside.length)
              next.push({ polygon: s.inside, lift: piece.lift + band.lift });
            if (s.outside.length)
              next.push({ polygon: s.outside, lift: piece.lift });
            if (s.cut && s.inside.length && s.outside.length) {
              const high = middle(s.inside);
              const lowSide = middle(s.outside);
              // The other bands' lift along this cut, the same both sides
              const m = middle(s.cut);
              const base = bands.reduce(
                (sum, other) =>
                  other === band || other.field(m) < 0 ? sum : sum + other.lift,
                0,
              );
              step(
                s.cut[0],
                s.cut[1],
                base,
                base + band.lift,
                lowSide,
                regions.outer(high),
              );
            }
          }
          pieces = next;
        }
        for (const piece of pieces) {
          face(
            piece.polygon,
            true,
            regions.outer(middle(piece.polygon)),
            piece.lift,
          );
          if (!regions.single && !(regions.hidden && isCoarse()))
            face(piece.polygon, false, regions.inner);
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
  walls.forEach(({ a, b, region, lift }, i) => {
    const A = evaluate(a);
    const B = evaluate(b);
    const na = (wallNormals.get(key(a)) ?? across[i]).clone().normalize();
    const nb = (wallNormals.get(key(b)) ?? across[i]).clone().normalize();
    const Ao = A.p.clone().addScaledVector(A.n, lift);
    const Bo = B.p.clone().addScaledVector(B.n, lift);
    const Ai = A.p.clone().addScaledVector(A.n, -surface.thickness);
    const Bi = B.p.clone().addScaledVector(B.n, -surface.thickness);
    // Wound to face the hole
    const quad = new THREE.Vector3()
      .subVectors(Bo, Ao)
      .cross(new THREE.Vector3().subVectors(Ai, Ao));
    const flip = quad.dot(across[i]) < 0;
    const verts: [THREE.Vector3, THREE.Vector3][] = flip
      ? [
          [Ao, na],
          [Ai, na],
          [Bo, nb],
          [Bo, nb],
          [Ai, na],
          [Bi, nb],
        ]
      : [
          [Ao, na],
          [Bo, nb],
          [Ai, na],
          [Bo, nb],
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
  fullSegments = 12,
): THREE.BufferGeometry {
  const segments = isCoarse() ? 6 : fullSegments;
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
    isCoarse() ? Math.round(count * 0.3) : count,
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

/** A pulled strap: the skin's small bumps, pushed into its path, evened out */
function taut(path: THREE.Vector3[], passes = 12) {
  let line = path;
  for (let n = 0; n < passes; n += 1)
    line = line.map((p, i) =>
      i === 0 || i === line.length - 1
        ? p
        : line[i - 1]
            .clone()
            .add(line[i + 1])
            .addScaledVector(p, 2)
            .multiplyScalar(0.25),
    );
  return line;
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

/**
 * A vent's outline, in the shell's angles (`a` round from the brow over
 * the top, `b` out towards the left ear), drawn on the left and mirrored
 */
type Outline = [number, number][];

/**
 * The road helmet's vents, as on a MET Trenta or a Giro Synthe: long
 * channels running from the brow back over the crown, between long fins,
 * a bridge across each halfway, their ends raked; ports low at the back
 * where the air leaves
 */
const ROAD_VENTS: Outline[] = [
  // Beside the middle fin: the big brow intake, then the crown channel,
  // their ends raked back like the fins' between them
  [
    [0.29, 0.08],
    [0.42, 0.245],
    [1.31, 0.225],
    [1.36, 0.08],
  ],
  [
    [1.52, 0.08],
    [1.57, 0.225],
    [2.5, 0.21],
    [2.58, 0.08],
  ],
  // The second row, over the temples
  [
    [0.42, 0.385],
    [0.58, 0.585],
    [1.31, 0.555],
    [1.36, 0.385],
  ],
  [
    [1.52, 0.385],
    [1.57, 0.555],
    [2.36, 0.53],
    [2.46, 0.385],
  ],
  // The long slot low along the side
  [
    [0.66, 0.72],
    [0.88, 0.93],
    [2.2, 0.87],
    [2.36, 0.71],
  ],
  // The exhausts at the back
  [
    [2.86, 0.09],
    [2.86, 0.29],
    [3.2, 0.31],
    [3.24, 0.1],
  ],
  [
    [2.76, 0.43],
    [2.76, 0.62],
    [3.1, 0.63],
    [3.15, 0.44],
  ],
];

/**
 * The aero helmet: big intakes at the brow either side of the middle, a
 * smaller one over each temple, a slot over the crown, exhausts under the
 * tail
 */
const AERO_VENTS: Outline[] = [
  // Three intakes each side of the middle, as on the current aero road
  // helmets (Specialized Evade, Kask Utopia): two long slots over the
  // brow running back, the inner one the longer
  [
    [0.27, 0.06],
    [0.3, 0.2],
    [0.6, 0.17],
    [0.64, 0.06],
  ],
  [
    [0.33, 0.31],
    [0.38, 0.47],
    [0.66, 0.42],
    [0.66, 0.29],
  ],
  // A channel over the crown, feeding the exhausts
  [
    [0.98, 0.09],
    [1.0, 0.24],
    [1.5, 0.21],
    [1.54, 0.09],
  ],
  // A small intake at the front of each side's scoop
  [
    [0.6, 1.0],
    [0.66, 1.12],
    [0.84, 1.12],
    [0.86, 1.0],
  ],
  // The exhausts in the tail: two each side, tall, where the air leaves
  [
    [2.5, 0.08],
    [2.48, 0.3],
    [2.92, 0.32],
    [2.96, 0.08],
  ],
  [
    [2.46, 0.46],
    [2.48, 0.68],
    [2.8, 0.66],
    [2.82, 0.46],
  ],
];
/**
 * The aero helmet's scoops, as on a Kask Utopia: a long hollow down each
 * side from the brow's corner, tapering back and up towards the tail,
 * sunk into the shell behind a crisp edge
 */
const AERO_SCOOP: Outline[] = [
  // Drawn as one flowing curve through these points
  new THREE.CatmullRomCurve3(
    [
      [0.5, 0.92],
      [0.6, 1.08],
      [1.4, 1.12],
      [2.3, 1.0],
      [2.8, 0.82],
      [2.5, 0.8],
      [1.5, 0.9],
      [0.8, 0.9],
    ].map(([a, b]) => new THREE.Vector3(a, b, 0)),
    true,
    'centripetal',
  )
    .getPoints(64)
    .slice(0, -1)
    .map(({ x, y }) => [x, y] as [number, number]),
];

/** The signed distance to a polygon, in its plane (Quilez) */
function polygonDistance(v: [number, number][], x: number, y: number) {
  let d = Infinity;
  let sign = 1;
  for (let i = 0, j = v.length - 1; i < v.length; j = i, i += 1) {
    const ex = v[j][0] - v[i][0];
    const ey = v[j][1] - v[i][1];
    const wx = x - v[i][0];
    const wy = y - v[i][1];
    const t = Math.min(
      1,
      Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey)),
    );
    d = Math.min(d, Math.hypot(wx - ex * t, wy - ey * t));
    const c1 = y >= v[i][1];
    const c2 = y < v[j][1];
    const c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sign = -sign;
  }
  return sign * d;
}

/** Rounding of the vents' corners, m */
const VENT_ROUND = 0.0035;

/** How far a parameter point is from the nearest vent, m: negative inside */
function ventField(outlines: Outline[], s: Shell, round = VENT_ROUND) {
  const along = (s.front + s.up) / 2;
  const across = (s.up + s.side) / 2;
  // Each outline in metres round the shell, both sides
  const flat = (o: Outline, side: number) =>
    o.map(
      ([a, b]) =>
        [a * along * Math.cos(b), side * b * across] as [number, number],
    );
  const polygons = outlines.flatMap((o) => [flat(o, 1), flat(o, -1)]);
  return ([a, b]: Param) => {
    const x = a * along * Math.cos(b);
    const y = b * across;
    let d = Infinity;
    for (const p of polygons) d = Math.min(d, polygonDistance(p, x, y));
    return d - round;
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
        // Hugging the skull behind, its arms rising into the shell
        y + 0.022 * Math.abs(t) + 0.034 * smooth(0.55, 1, Math.abs(t)),
        Math.sin(angle) * 0.09,
      ),
    );
  }
  // Drawn in on the skull behind, over the hair; its ends stay in the shell
  const path = curve(ring, 40).map((p, i, all) => {
    const t = Math.abs((2 * i) / (all.length - 1) - 1);
    const q = p.clone();
    for (let n = 0; n < 12; n += 1)
      q.addScaledVector(headNormal(head, q), 0.007 - head(q.x, q.y, q.z));
    return p.lerp(q, 1 - smooth(0.5, 0.95, t));
  });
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
  const dial = new THREE.CylinderGeometry(0.014, 0.0155, 0.008, 32);
  // Flat on the head, as the nape slopes there
  const out = headNormal(head, back).setZ(0).normalize();
  const lie = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(-1, 0, 0),
    out,
  );
  dial.rotateZ(Math.PI / 2).applyQuaternion(lie);
  dial.translate(back.x + 0.0055 * out.x, back.y + 0.0055 * out.y, back.z);
  builder.add(dial, HELMET_REGION.strap);
  const ring2 = new THREE.TorusGeometry(0.0112, 0.0014, 6, 32);
  ring2.rotateY(Math.PI / 2).applyQuaternion(lie);
  ring2.translate(back.x + 0.0096 * out.x, back.y + 0.0096 * out.y, back.z);
  builder.add(ring2, HELMET_REGION.accent);
}

/**
 * The straps: on each side one from the rim before the ear and one from
 * behind it, joined under the ear by a divider, then down along the jaw to
 * the buckle under the chin. Flat webbing, kept a few millimetres off the
 * skin.
 */
function straps(builder: Builder, s: Shell, head: HeadField) {
  const chin = clearOf(head, [new THREE.Vector3(0.05, -0.045, 0)], 0.007)[0];
  for (const side of [1, -1]) {
    const junction = clearOf(
      head,
      [new THREE.Vector3(0.012, 0.018, side * 0.08)],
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
      [front, new THREE.Vector3(0.042, 0.055, side * 0.09), junction],
      [behind, new THREE.Vector3(-0.035, 0.045, side * 0.09), junction],
      [
        junction,
        new THREE.Vector3(0.035, -0.012, side * 0.064),
        chin.clone().setZ(side * 0.006),
      ],
    ];
    for (const [n, leg] of legs.entries()) {
      // (Further off under the jaw, where the skin moves with the neck)
      const off = n === 2 ? 0.0075 : 0.0045;
      // Pulled tight, it would cut into the jaw: stood off it again after
      const path = taut(
        clearOf(head, taut(clearOf(head, curve(leg, 30), off)), off),
        4,
      );
      // Its face turned evenly along the way, not with each bump of the skin
      const faces = taut(path.map((p) => headNormal(head, p)));
      builder.add(
        sweep(
          path,
          (i, tangent) => new THREE.Vector3().crossVectors(faces[i], tangent),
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

/**
 * The point of a shell's lower edge in a direction seen from above (angle
 * from straight ahead towards the left ear): on its outside, at the rim
 */
function rimPoint(s: Shell, angle: number) {
  // Down the shell's meridian at this angle, on its own parametric
  // surface: the point at elevation e
  const at = (e: number) => {
    const h = Math.cos(e);
    const b = Math.asin(h * Math.sin(angle));
    const a = Math.atan2(Math.sin(e), h * Math.cos(angle));
    return shellPoint(s, a, b, new THREE.Vector3());
  };
  let lo = -1.2;
  let hi = 1.4;
  for (let i = 0; i < 30; i += 1) {
    const e = (lo + hi) / 2;
    const q = at(e);
    if (q.y > rimHeight(s, q.x, q.z)) hi = e;
    else lo = e;
  }
  return at(hi);
}

/** The cap's peak: short, stiff, flicked up, its underside in the accent */
function peak(builder: Builder, s: Shell) {
  const surface: Surface = {
    thickness: 0.0034,
    at: ([u, v], point, normal) => {
      // (From the left round to the right, so its top is the sheet's outside)
      const angle = -v;
      // Out of the cap's band itself, under its hem: one piece with it
      const base = rimPoint(s, angle * 0.92).add(
        new THREE.Vector3(0, -0.0032, 0),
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
      // Long in the middle, rounded off towards the temples, where it runs
      // out under the hem
      const length =
        0.052 *
        (0.05 + 0.95 * Math.pow(Math.max(0, Math.cos(angle * 2.36)), 0.62));
      // (Its root well under the hem, right to the corners)
      point
        .copy(base)
        .addScaledVector(outward, -0.004)
        .addScaledVector(dir, u * length);
      // Curved across, as a peak is: its corners bent down
      point.y -= 0.007 * u * (angle / 0.82) ** 2;
      // The peak's top faces up and back
      const sideways = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle));
      normal.crossVectors(dir, sideways).normalize();
      if (normal.y < 0) normal.negate();
    },
  };
  cutSheet(
    builder,
    surface,
    { u: [-0.1, 1.06, 14], v: [-0.9, 0.9, 44] },
    // Cut inside the grid on every side: the peak's edges get their walls
    ([u, v]) => Math.min(u + 0.08, 1 - u, 0.66 - Math.abs(v)),
    {
      outer: () => HELMET_REGION.shell,
      inner: HELMET_REGION.accent,
      wall: () => HELMET_REGION.accent,
    },
  );
}

/**
 * The lines a shell's colours change along, as a height over the rim that
 * varies round the head (`ahead` 1 straight ahead, 0 at the ears, -1
 * behind): the dark lower shell, then the accent's panel sweeping back and
 * up from the temples, as on a Synthe
 */
const LINES = {
  road: {
    wrap: (ahead: number) =>
      ahead >= 0 ? 0.01 - 0.005 * ahead : 0.01 - 0.01 * ahead,
    panel: (ahead: number) => -0.01 + 0.058 * smooth(0.92, -0.9, ahead),
  },
  aero: {
    wrap: (ahead: number) =>
      ahead >= 0 ? 0.008 - 0.003 * ahead : 0.008 - 0.006 * ahead,
  },
};

/**
 * A helmet's mesh, with the regions its shader colours: the shell, the
 * accent (a panel sweeping back along the sides, the dial's ring, the
 * cap's peak underneath), the foam (the matte lower shell, the liner, the
 * inside), the straps. `head` keeps the straps and the cradle off the face.
 */
export function helmetGeometry(
  style: HelmetStyle,
  k: number,
  headScaled?: HeadField,
  /** Of the sheets' full resolution: lower for a lighter mesh */
  fine = { u: 1, v: 1 },
): THREE.BufferGeometry | null {
  return finely(fine, () => buildHelmet(style, k, headScaled));
}

function buildHelmet(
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
  const outlines =
    style === 'aero' ? AERO_VENTS : style === 'road' ? ROAD_VENTS : [];
  const vent = outlines.length ? ventField(outlines, s) : () => Infinity;
  const point = new THREE.Vector3();
  const centre = new THREE.Vector3(...s.c);
  // The fins between the vents crowned, their edges rolled down into the
  // vents: the shell reads sculpted rather than drilled
  const crown = outlines.length ? 0.002 : 0;
  const outside = (a: number, b: number, out: THREE.Vector3) => {
    shellPoint(s, a, b, out);
    if (!crown) return out;
    const lift = crown * smooth(-0.0005, 0.007, vent([a, b]));
    const radial = out.clone().sub(centre).normalize();
    return out.addScaledVector(radial, lift);
  };
  const e = 1e-4;
  const pa = new THREE.Vector3();
  const pb = new THREE.Vector3();
  const surface: Surface = {
    thickness: s.thickness,
    at: ([a, b], out, normal) => {
      outside(a + e, b, pa).sub(outside(a - e, b, point));
      outside(a, b + e, pb).sub(outside(a, b - e, point));
      normal.crossVectors(pb, pa).normalize();
      outside(a, b, out);
      if (normal.dot(point.copy(out).sub(centre)) < 0) normal.negate();
    },
  };
  const above =
    (line: (ahead: number) => number) =>
    ([a, b]: Param) => {
      shellPoint(s, a, b, point);
      const ahead = Math.cos(Math.atan2(point.z, point.x - s.c[0]));
      return point.y - rimHeight(s, point.x, point.z) - line(ahead);
    };
  const rimField = above(() => 0);
  const keep = (p: Param) => Math.min(rimField(p), vent(p));
  const wrap = style === 'classic' ? null : above(LINES[style].wrap);
  // The second colour: a panel sweeping back along the road helmet's
  // sides, the hollow of the aero helmet's scoops
  const panel =
    style === 'road'
      ? above(LINES.road.panel)
      : style === 'aero'
        ? ventField(AERO_SCOOP, s, 0.012)
        : null;
  const grid = {
    // The cap comes down below the shell's middle at the temples: its
    // grid goes right round under the front and the back to get there
    u: (style === 'classic'
      ? [-Math.PI / 2, Math.PI * 1.5, 136]
      : [0.0, Math.PI + 0.75, style === 'aero' ? 140 : 108]) as [
      number,
      number,
      number,
    ],
    v: [
      -1.5707,
      1.5707,
      style === 'classic' ? 44 : style === 'aero' ? 80 : 52,
    ] as [number, number, number],
  };
  const corners = outlines.flat();
  const marks = {
    u: corners.map(([a]) => a),
    v: [0, ...corners.flatMap(([, b]) => [b, -b])],
  };
  const shellRegions = {
    // The lower shell matte and dark, the accent over it, the shell over
    // both, each a little proud of the one under it
    outer: (p: Param) =>
      wrap && wrap(p) < 0
        ? HELMET_REGION.foam
        : panel && panel(p) < 0
          ? HELMET_REGION.accent
          : HELMET_REGION.shell,
    bands:
      wrap && panel
        ? [
            { field: wrap, lift: 0.0016 },
            // (The aero shell is one piece: only the paint changes)
            { field: panel, lift: style === 'aero' ? 0 : 0.0012 },
          ]
        : undefined,
    inner: HELMET_REGION.foam,
    hidden: true,
    // The rim and the vents show the foam under the shell
    wall: () =>
      style === 'classic' ? HELMET_REGION.shell : HELMET_REGION.foam,
  };
  cutSheet(builder, surface, grid, keep, shellRegions, marks);
  if (outlines.length) {
    // The liner seen down every vent: dark foam a few millimetres under
    // the shell, its channels following the vents
    const depth = s.thickness + 0.004;
    const floor: Surface = {
      thickness: 0.002,
      at: (p, out, normal) => {
        surface.at(p, out, normal);
        // Never closer than a couple of millimetres to the brow
        const room = head(
          out.x - normal.x * depth,
          out.y - normal.y * depth,
          out.z - normal.z * depth,
        );
        out.addScaledVector(normal, -depth - Math.min(0, room - 0.006));
      },
    };
    cutSheet(
      builder,
      floor,
      grid,
      (p) => Math.min(rimField(p), 0.004 - vent(p)),
      {
        single: true,
        outer: () => HELMET_REGION.foam,
        inner: HELMET_REGION.foam,
        wall: () => HELMET_REGION.foam,
      },
      marks,
    );
  }
  if (style === 'classic') {
    peak(builder, s);
    // The band's hem: a rolled edge all round the rim, over the peak's
    // root, so the peak is sewn on rather than stuck to the edge
    const hem: THREE.Vector3[] = [];
    for (let n = 0; n <= 72; n += 1)
      hem.push(rimPoint(s, (n / 72) * Math.PI * 2));
    builder.add(
      sweep(
        hem,
        (i, tangent) =>
          new THREE.Vector3()
            .subVectors(hem[i], new THREE.Vector3(...s.c))
            .setY(0)
            .cross(tangent)
            .cross(tangent)
            .negate(),
        () => 0.0048,
        () => 0.0034,
        10,
      ),
      HELMET_REGION.shell,
    );
    // Six panels sewn together: a raised seam from the band up to the button
    for (let n = 0; n < 6; n += 1) {
      const azimuth = (n / 6) * Math.PI * 2 + Math.PI / 6;
      const seam: THREE.Vector3[] = [];
      for (let e = Math.PI / 2 - 0.08; e > -0.6; e -= 0.04) {
        // On the shell's own surface, a hair proud of it
        const h = Math.cos(e);
        const q = shellPoint(
          s,
          Math.atan2(Math.sin(e), h * Math.cos(azimuth)),
          Math.asin(h * Math.sin(azimuth)),
          new THREE.Vector3(),
        );
        q.addScaledVector(q.clone().sub(centre).normalize(), 0.0004);
        if (q.y < rimHeight(s, q.x, q.z) + 0.001) break;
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
  /** Of the sheets' full resolution: lower for a lighter mesh */
  fine = { u: 1, v: 1 },
): { frame: THREE.BufferGeometry; lens: THREE.BufferGeometry } | null {
  return finely(fine, () => buildGlasses(style, index, k, headScaled));
}

function buildGlasses(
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
        bridge - 0.001,
        yc + 0.002,
        side * (ez + 0.002),
      );
      // The rim turned a touch to follow the face
      const turn = new THREE.Matrix4().makeRotationY(-side * 0.12);
      const bulge = r * 7;
      const open = Math.asin(r / bulge);
      const rim = new THREE.TorusGeometry(r, 0.0016, 10, 64);
      rim
        .rotateY(Math.PI / 2)
        .applyMatrix4(turn)
        .translate(centre.x, centre.y, centre.z);
      frame.add(rim, 0);
      const disc = new THREE.SphereGeometry(
        bulge,
        48,
        8,
        0,
        Math.PI * 2,
        0,
        open,
      );
      // A shallow dome: the lens bulging forward
      disc.rotateZ(-Math.PI / 2).translate(-bulge * Math.cos(open), 0, 0);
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
          centre.x - 0.0024,
          centre.y + 0.006,
          side * (ez + r + 0.0012),
        ),
      );
    }
    // The bridge, arched over the nose
    const arch = curve(
      [
        new THREE.Vector3(bridge - 0.001, yc + 0.009, ez - r + 0.003),
        new THREE.Vector3(bridge + 0.0045, yc + 0.013, 0),
        new THREE.Vector3(bridge - 0.001, yc + 0.009, -(ez - r + 0.003)),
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
    // How far up the lens: its mirror's colour turns with it (lensMaterial)
    const pos = lens.positions;
    for (let i = 0; i < pos.length / 3; i += 1) {
      const t = smooth(drop, top, pos[i * 3 + 1]);
      lens.colours[i * 3] =
        lens.colours[i * 3 + 1] =
        lens.colours[i * 3 + 2] =
          t;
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
    {
      // Its rim right round the lens, slim under the eyes, one loop closed
      // on itself behind the brow bar; on the shield no more than the
      // lens's own dark edge
      const loop = [...outline, ...outline.slice(0, 2)].map(([z, y]) =>
        lensAt(z, y, p)
          .clone()
          .add(new THREE.Vector3(0.0006, 0, 0)),
      );
      frame.add(
        sweep(
          curve(loop, isCoarse() ? 48 : 160),
          () => new THREE.Vector3(1, 0, 0),
          () => (shield ? 0.0022 : 0.0034),
          () => (shield ? 0.0014 : 0.0026),
          8,
        ),
        0,
      );
    }
    // Nose pads, resting on the bridge
    for (const side of [1, -1]) {
      const at = new THREE.Vector3(bridge + 0.0015, yc - 0.006, side * 0.0085);
      const pad = isCoarse()
        ? new THREE.SphereGeometry(1, 7, 5)
        : new THREE.SphereGeometry(1, 14, 10);
      pad
        .scale(0.003, 0.007, 0.0035)
        .rotateX(side * 0.35)
        .translate(at.x, at.y, at.z);
      frame.add(pad, 0);
    }
    for (const side of [1, -1])
      temples.push(
        lensAt(side * reach * 0.985, top - 0.006, p)
          .clone()
          .add(new THREE.Vector3(-0.002, 0, 0)),
      );
  }

  // The arms: back along the temples, rising to rest in the crease over
  // each ear's root (its top is about 1.5 cm over the eyes), then down
  // behind it; level at the eyes they ran across the ear itself
  for (const start of temples) {
    const side = Math.sign(start.z);
    const raw = [
      start,
      new THREE.Vector3(start.x - 0.03, yc + 0.01, side * 0.084),
      new THREE.Vector3(0.02, yc + 0.016, side * 0.087),
      new THREE.Vector3(-0.008, yc + 0.017, side * 0.087),
      new THREE.Vector3(-0.03, yc + 0.006, side * 0.085),
      new THREE.Vector3(-0.044, yc - 0.016, side * 0.081),
    ];
    const path = taut(clearOf(head, curve(raw, 40), 0.0045), 24);
    frame.add(
      sweep(
        path,
        () => new THREE.Vector3(0, 1, 0),
        (t) => (style === 'round' ? 0.003 : 0.0092 - 0.0048 * t),
        () => (style === 'round' ? 0.0026 : 0.0028),
        10,
      ),
      0,
    );
    // The hinge: a block between the lens's corner and the arm; on the round
    // ones a small end-piece soldered to the rim
    {
      const slim = style === 'round';
      const along = path[2].clone().sub(path[0]).normalize();
      frame.add(
        pod(
          path[0].clone().addScaledVector(along, 0.002),
          slim ? [0.0042, 0.0026, 0.002] : [0.0085, 0.0056, 0.0026],
          along,
          new THREE.Vector3(0, 0, side),
        ),
        0,
      );
    }
  }
  return { frame: frame.build(k), lens: lens.build(k) };
}
