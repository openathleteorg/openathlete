import * as THREE from 'three';
import {
  mergeGeometries,
  mergeVertices,
} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { meshTagged } from './head';
import {
  type Primitive,
  Sculpture,
  type Step,
  type Vec3,
  basisAlong,
  basisEuler,
  ellipsoid,
  halfSpace,
  intersect,
  roundCone,
  sphere,
} from './sdf';

/**
 * Hands and shoes, sculpted finer than the body: the hand closed round a
 * brake hood, the road shoe with its sole, strap, dial and cleat. Each is
 * built for the left side and mirrored for the right.
 */

export const HAND_REGION = {
  glove: 0,
  skin: 1,
  palm: 2,
  strap: 3,
  nail: 4,
} as const;
export const SHOE_REGION = {
  upper: 0,
  accent: 1,
  sole: 2,
  hardware: 3,
  lining: 4,
} as const;

/** A primitive moved by `dy(x)` along y: the toe's spring, a finger's curl */
function lifted(
  p: Primitive,
  dy: (x: number) => number,
  most: number,
): Primitive {
  return {
    centre: p.centre,
    radius: p.radius + most,
    distance: (x, y, z) => p.distance(x, y - dy(x), z),
  };
}

/** A smooth union of a few primitives, as one primitive */
function blend(parts: Primitive[], k: number): Primitive {
  const sculpture = new Sculpture(parts.map((shape) => ({ shape, k, tag: 0 })));
  let radius = 0;
  const centre: Vec3 = [0, 0, 0];
  for (const part of parts)
    for (let i = 0; i < 3; i += 1) centre[i] += part.centre[i] / parts.length;
  for (const part of parts)
    radius = Math.max(
      radius,
      Math.hypot(
        part.centre[0] - centre[0],
        part.centre[1] - centre[1],
        part.centre[2] - centre[2],
      ) + part.radius,
    );
  return { centre, radius, distance: (x, y, z) => sculpture.distance(x, y, z) };
}

/**
 * Where the wrist joint is in the hand's sculpting frame, and the way up
 * the forearm from it (with the forearm's front), as the rider sits on the
 * hoods: the forearm comes down onto the hand from above, behind and a
 * little outside. The hand mesh is moved so the joint is its origin.
 */
const WRIST_JOINT: Vec3 = [0, -0.012, 0.012];
/** The hoods' bodies, as the bar a hand round them holds, m */
export const HOOD_RADIUS = 0.019;
/** The bar under its tape, on the tops and the drops, m */
export const BAR_RADIUS = 0.0142;
export const FOREARM: Vec3 = [-0.775, 0.577, 0.259];
export const FOREARM_FRONT: Vec3 = [0.491, 0.807, -0.328];

/** The fingers' layout on the hood, for a 1.78 m rider */
const FINGERS = [
  { z: 0.006, back: 0.002, lengths: [0.039, 0.023, 0.018], r: 0.0092 },
  { z: 0.0245, back: 0.0, lengths: [0.043, 0.026, 0.019], r: 0.0095 },
  { z: 0.0425, back: 0.003, lengths: [0.041, 0.025, 0.019], r: 0.009 },
  { z: 0.0585, back: 0.011, lengths: [0.031, 0.019, 0.017], r: 0.008 },
];
const THUMB: Vec3[] = [
  [0.02, -0.026, -0.022],
  [0.054, -0.042, -0.02],
  [0.082, -0.054, -0.014],
  [0.101, -0.06, -0.007],
];
const THUMB_R = [0.0118, 0.0102, 0.0092, 0.0082];

/**
 * The bar a hand holds, in the hand's frame (s = 1, before the wrist is
 * moved to the origin): a cylinder along z of this radius, its axis under
 * the palm a little behind the knuckles, the hand's middle on it
 */
export function gripCentre(radius: number): Vec3 {
  return [0.072, -0.031 - radius, 0.032];
}

/** Where the wrist joint is in that frame */
export const WRIST_AT: Vec3 = WRIST_JOINT;

/**
 * The next point round a circle (centre c, radius r, in xy) at a chord's
 * length l from p, going round clockwise (`way` -1) or anticlockwise;
 * from outside the circle, the first point the chord can reach it, else as
 * far as it reaches towards the tangent
 */
function roundFrom(
  p: [number, number],
  c: [number, number],
  r: number,
  l: number,
  way: 1 | -1,
): [number, number] {
  const dx = p[0] - c[0];
  const dy = p[1] - c[1];
  const d = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  if (Math.abs(d - r) < 1e-5) {
    // On the circle: a chord of length l onwards
    const step = 2 * Math.asin(Math.min(1, l / (2 * r)));
    const a = angle + way * step;
    return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r];
  }
  // Circle-circle intersection: around p of radius l, around c of radius r
  const a = (l * l - r * r + d * d) / (2 * d);
  const h2 = l * l - a * a;
  if (d > r && h2 >= 0 && a <= d) {
    const h = Math.sqrt(h2);
    const mx = p[0] - (dx / d) * a;
    const my = p[1] - (dy / d) * a;
    const options: [number, number][] = [
      [mx + (dy / d) * h, my - (dx / d) * h],
      [mx - (dy / d) * h, my + (dx / d) * h],
    ];
    // The one met first going round the given way
    const turn = (q: [number, number]) => {
      let t = (Math.atan2(q[1] - c[1], q[0] - c[0]) - angle) * way;
      while (t < 0) t += Math.PI * 2;
      return t;
    };
    return turn(options[0]) < turn(options[1]) ? options[0] : options[1];
  }
  // Too far: towards the tangent point on that side
  const t = Math.acos(Math.min(1, r / d));
  const ta = angle + way * t;
  const tx = c[0] + Math.cos(ta) * r - p[0];
  const ty = c[1] + Math.sin(ta) * r - p[1];
  const tl = Math.hypot(tx, ty) || 1;
  return [p[0] + (tx / tl) * l, p[1] + (ty / tl) * l];
}

/**
 * Each finger's joints, knuckle to tip, for a 1.78 m rider, wrapped round
 * a bar of this radius (see gripCentre): over its top, down its front and
 * under it, each phalanx touching it
 */
function fingerJoints(radius: number): Vec3[][] {
  const [cx, cy] = gripCentre(radius);
  return FINGERS.map((f, i) => {
    // The little finger's knuckle lower: the knuckles follow the hand's arch
    const drop = i === 3 ? 0.006 : i === 2 ? 0.002 : 0;
    const joints: Vec3[] = [[0.108 - f.back, -0.006 - drop, f.z]];
    // The finger's middle a radius off the bar, its pad on it
    const r = radius + f.r * 0.92;
    for (let j = 0; j < 3; j += 1) {
      const at = joints[j];
      const [x, y] = roundFrom([at[0], at[1]], [cx, cy], r, f.lengths[j], -1);
      joints.push([x, y, at[2]]);
    }
    return joints;
  });
}

/**
 * The thumb's joints from its base, round the bar the other way: under it
 * from behind, its tip coming up in front to meet the index finger
 */
function thumbJoints(radius: number): Vec3[] {
  const [cx, cy] = gripCentre(radius);
  const r = radius + THUMB_R[2];
  const joints: Vec3[] = [THUMB[0]];
  for (let j = 0; j < 3; j += 1) {
    const at = joints[j];
    const l = Math.hypot(
      THUMB[j + 1][0] - THUMB[j][0],
      THUMB[j + 1][1] - THUMB[j][1],
      THUMB[j + 1][2] - THUMB[j][2],
    );
    const [x, y] =
      j === 0
        ? // The first bone, from the mound down the bar's back
          roundFrom([at[0], at[1]], [cx, cy], r, l, 1)
        : roundFrom([at[0], at[1]], [cx, cy], r, l, 1);
    // Drawing in towards the index finger as it goes round
    joints.push([x, y, lerpN(THUMB[0][2], -0.004, (j + 1) / 3)]);
  }
  return joints;
}

const lerpN = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Where a fingerless glove stops: on each finger halfway along its first
 * phalanx, on the thumb at its last joint. Each cut: a point on it, the
 * finger's direction there (bare beyond), how far round the finger it
 * reaches, and the finger's bone, to know which finger a point is on.
 */
function gloveCuts(radius: number): {
  at: Vec3;
  along: Vec3;
  reach: number;
  bone: [Vec3, Vec3][];
}[] {
  const unit = (a: Vec3, b: Vec3): Vec3 => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
  };
  const thumbAt = thumbJoints(radius);
  const fingers = fingerJoints(radius).map((joints, i) => ({
    at: [
      (joints[0][0] + joints[1][0]) / 2,
      (joints[0][1] + joints[1][1]) / 2,
      (joints[0][2] + joints[1][2]) / 2,
    ] as Vec3,
    along: unit(joints[0], joints[1]),
    reach: FINGERS[i].r * 1.7,
    bone: [0, 1, 2].map((j) => [joints[j], joints[j + 1]] as [Vec3, Vec3]),
  }));
  const thumb = {
    at: thumbAt[2],
    along: unit(thumbAt[2], thumbAt[3]),
    reach: THUMB_R[2] * 1.8,
    bone: [
      [thumbAt[1], thumbAt[2]] as [Vec3, Vec3],
      [thumbAt[2], thumbAt[3]] as [Vec3, Vec3],
    ],
  };
  return [...fingers, thumb];
}

/**
 * The left hand on a hood, in the hand bone's frame (x along the hand,
 * y up off its back, z out to the left: the little finger's side), the
 * wrist at the origin. As a rider holds the hoods: the palm and the web
 * of the thumb on the hood's top, the thumb down its inner side, the
 * knuckles across it just behind the hood's peak, the four fingers
 * curled over its front onto the brake lever. A fingerless glove covers
 * the palm and the first joint of the fingers, a strap round the wrist.
 *
 * The hood, in this frame: its top near y = -0.03 from x = 0.06 to 0.12,
 * centred on z = 0.012, 2.7 cm wide; its peak at (0.122, -0.028); the
 * lever's blade dropping from (0.12, -0.06) to (0.145, -0.10).
 */
export function sculptHand(
  s: number,
  gloved = true,
  radius = HOOD_RADIUS,
): Sculpture {
  const steps: Step[] = [];
  const add = (shape: Primitive, k: number, tag: number = HAND_REGION.glove) =>
    steps.push({ shape, k: k * s, tag });
  const P = (x: number, y: number, z: number): Vec3 => [x * s, y * s, z * s];
  const R = (x: number, y: number, z: number): Vec3 => [x * s, y * s, z * s];
  // The hood sits in the web between thumb and index: the index finger
  // over its lever, the other three lined up outside it, the hand's back
  // above and a little outside the hood
  const zHand = 0.026;
  // The glove's cuff, round the wrist and on up the forearm's own axis
  // (WRIST_JOINT, FOREARM), a flattened oval a little fuller than the
  // forearm's end inside it, and the strap closing it. Bare, a skin
  // cuff would read as a bracelet
  const cuffBasis = basisAlong(FOREARM, FOREARM_FRONT);
  const onForearm = (t: number) =>
    P(
      WRIST_JOINT[0] + FOREARM[0] * t,
      WRIST_JOINT[1] + FOREARM[1] * t,
      WRIST_JOINT[2] + FOREARM[2] * t,
    );
  if (gloved) {
    // Cut square across, so the forearm comes out of a clean opening, a
    // few millimetres clear all round, whatever the bike's reach does to
    // the wrist's angle
    const rim = halfSpace(onForearm(0.036), FOREARM);
    add(
      intersect(
        [ellipsoid(onForearm(0.012), R(0.04, 0.0225, 0.028), cuffBasis), rim],
        0.0015 * s,
      ),
      0,
    );
    add(
      intersect(
        [ellipsoid(onForearm(0.03), R(0.009, 0.0196, 0.0244), cuffBasis), rim],
        0.0015 * s,
      ),
      0.002,
      HAND_REGION.strap,
    );
  } else
    // Bare, the wrist narrows to the forearm's own section and melts into it
    add(ellipsoid(onForearm(0.012), R(0.04, 0.0172, 0.0228), cuffBasis), 0);
  // The back of the hand: broad and flat, a gentle arch across
  add(
    ellipsoid(
      P(0.055, -0.004, zHand),
      R(0.056, 0.0135, 0.041),
      basisEuler(0.06, 0, -0.08),
    ),
    0.016,
  );
  // The palm's pad on the hood's top, and the two mounds either side: the
  // thumb's down the hood's inner side, the heel of the hand outside it
  add(
    ellipsoid(P(0.06, -0.021, zHand - 0.008), R(0.046, 0.011, 0.03)),
    0.012,
    HAND_REGION.palm,
  );
  add(
    ellipsoid(
      P(0.028, -0.024, -0.012),
      R(0.034, 0.016, 0.017),
      basisEuler(0.35, 0, 0),
    ),
    0.012,
    HAND_REGION.palm,
  );
  add(
    ellipsoid(
      P(0.04, -0.025, zHand + 0.026),
      R(0.036, 0.019, 0.014),
      basisEuler(-0.3, 0, 0),
    ),
    0.012,
    HAND_REGION.palm,
  );
  // The fingers: three phalanges each, over the hood's peak and down its
  // front, the pads resting on the lever's blade
  /**
   * A nail on the phalanx a→b of radius r at its tip, on its back: the
   * side `back` faces (by default the finger's dorsal side, in its plane)
   */
  const nail = (a: Vec3, b: Vec3, r: number, back?: Vec3) => {
    const dir: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...dir);
    const d: Vec3 = [dir[0] / l, dir[1] / l, dir[2] / l];
    const n: Vec3 = back ?? [-d[1], d[0], 0];
    const nl = Math.hypot(...n);
    const at: Vec3 = [
      a[0] + dir[0] * 0.62 + (n[0] / nl) * r * 0.88,
      a[1] + dir[1] * 0.62 + (n[1] / nl) * r * 0.88,
      a[2] + dir[2] * 0.62 + (n[2] / nl) * r * 0.88,
    ];
    add(
      ellipsoid(P(...at), R(r * 0.72, r * 0.2, r * 0.62), basisAlong(d, n)),
      0.0006,
      HAND_REGION.nail,
    );
  };
  fingerJoints(radius).forEach((joints, i) => {
    const f = FINGERS[i];
    const [k0] = joints;
    // The knuckle: a rounded bump on the back of the hand
    add(sphere(P(k0[0] - 0.007, k0[1] + 0.002, k0[2]), f.r * 1.1 * s), 0.009);
    for (let j = 0; j < 3; j += 1)
      // Joints rounded; neighbouring fingers touch but stay distinct. The
      // glove's edge is painted from gloveCuts, exactly, not by the steps
      add(
        roundCone(
          P(...joints[j]),
          P(...joints[j + 1]),
          f.r * (1 - j * 0.07) * s,
          f.r * (0.93 - j * 0.1) * s,
        ),
        j === 0 ? 0.0018 : 0.0016,
      );
    // The nail, on the back of the last phalanx near its tip, a hair proud
    nail(joints[2], joints[3], f.r * 0.73);
  });
  // The thumb: from its mound down the hood's inner side, the tip under it
  const thumb = thumbJoints(radius);
  nail(thumb[2], thumb[3], THUMB_R[3], [0, 0, -1]);
  for (let j = 0; j < 3; j += 1)
    add(
      roundCone(
        P(...thumb[j]),
        P(...thumb[j + 1]),
        THUMB_R[j] * s,
        THUMB_R[j + 1] * s,
      ),
      j === 0 ? 0.01 : 0.002,
    );
  return new Sculpture(steps);
}

/** The toe's spring off the ground, m, at x m along the shoe (for s = 1) */
const toeSpring = (x: number) => {
  const t = Math.min(1, Math.max(0, (x - 0.13) / 0.085));
  return 0.014 * t * t;
};

/**
 * The last a road shoe is built round, in the foot bone's frame (x
 * forward along the sole, y up, z out to the left: the outer side), the
 * ankle at the origin, the sole's top at `T` m (for s = 1): a narrow heel,
 * a broad forefoot and a low toe box turning towards the big toe. About
 * 28 cm long for a 1.78 m rider.
 */
function shoeLast(s: number, T: number): Primitive {
  const P = (x: number, y: number, z: number): Vec3 => [x * s, y * s, z * s];
  return blend(
    [
      ellipsoid(P(-0.031, T + 0.044, 0.002), P(0.039, 0.049, 0.031)),
      ellipsoid(P(0.045, T + 0.041, -0.002), P(0.075, 0.044, 0.036)),
      ellipsoid(P(0.122, T + 0.023, -0.006), P(0.064, 0.025, 0.042)),
      ellipsoid(
        P(0.178, T + 0.014, -0.012),
        P(0.046, 0.0145, 0.029),
        basisEuler(0, 0.22, 0),
      ),
    ],
    0.03 * s,
  );
}

/**
 * The left shoe's upper: the last above the sole, cut at the collar (high
 * at the heel, lower over the instep), a low padded tongue, the opening
 * round the ankle lined. Smooth on purpose: the straps, panels and seams
 * are painted (`shoeMaterial`), the dials and wires are their own meshes,
 * so nothing finer than the field's cells has to be sculpted.
 */
export function sculptShoe(s: number, spindle: [number, number]): Sculpture {
  const steps: Step[] = [];
  const P = (x: number, y: number, z: number): Vec3 => [x * s, y * s, z * s];
  const T = shoeSoleTop(spindle, s) / s;
  const spring = (x: number) => toeSpring(x / s) * s;
  const add = (shape: Primitive, k: number, tag: number = SHOE_REGION.upper) =>
    steps.push({ shape: lifted(shape, spring, 0.015 * s), k: k * s, tag });
  const carve = (shape: Primitive, k: number, tag: number) =>
    steps.push({
      shape: lifted(shape, spring, 0.015 * s),
      k: k * s,
      tag,
      carve: true,
    });
  add(
    intersect(
      [
        shoeLast(s, T),
        // Its bottom inside the sole, which wraps up over it
        halfSpace(P(0, T + 0.003, 0), [0, -1, 0]),
        halfSpace(P(0, T + 0.08, 0), [0.14, 1, 0]),
      ],
      0.006 * s,
    ),
    0,
  );
  // The tongue, filling the instep up to the ankle's front, flush
  add(
    ellipsoid(
      P(0.048, T + 0.069, -0.002),
      P(0.046, 0.012, 0.024),
      basisEuler(0, 0, 0.32),
    ),
    0.014,
  );
  // The opening round the ankle, its collar padded and lined
  carve(
    ellipsoid(P(-0.014, T + 0.102, 0.0), P(0.042, 0.032, 0.029)),
    0.008,
    SHOE_REGION.lining,
  );
  return new Sculpture(steps);
}

/** A region one-hot, as the shoe's shader reads it: accent, sole, hardware, lining */
const SOLE_TAG: [number, number, number, number] = [0, 1, 0, 0];
const HARDWARE_TAG: [number, number, number, number] = [0, 0, 1, 0];
const ACCENT_TAG: [number, number, number, number] = [1, 0, 0, 0];
/** Accent and hardware at once: bare metal (the cleat's bolts) */
const METAL_TAG: [number, number, number, number] = [1, 0, 1, 0];

/** A geometry keeping only position and normal, tagged with one region */
function tagged(
  g: THREE.BufferGeometry,
  tag: [number, number, number, number],
) {
  const out = (g.index ? g : g.toNonIndexed()).clone();
  for (const name of Object.keys(out.attributes))
    if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
  if (!out.index) {
    const n = out.getAttribute('position').count;
    out.setIndex(Array.from({ length: n }, (_, i) => i));
  }
  const n = out.getAttribute('position').count;
  const region = new Float32Array(n * 4);
  for (let v = 0; v < n; v += 1) region.set(tag, v * 4);
  out.setAttribute('region', new THREE.BufferAttribute(region, 4));
  return out;
}

/**
 * The last's outline seen from above at one height, as a closed loop of
 * `count` points evenly spaced along it, counter-clockwise in (x, z)
 */
function lastOutline(last: Primitive, y: number, s: number, count: number) {
  const cx = 0.075 * s;
  const cz = -0.004 * s;
  const raw: [number, number][] = [];
  const steps = 360;
  for (let i = 0; i < steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let lo = 0;
    let hi = 0.25 * s;
    for (let k = 0; k < 32; k += 1) {
      const mid = (lo + hi) / 2;
      if (last.distance(cx + dx * mid, y, cz + dz * mid) < 0) lo = mid;
      else hi = mid;
    }
    raw.push([cx + dx * lo, cz + dz * lo]);
  }
  // Even spacing along the loop: the toe and heel as finely as the sides
  const lengths = [0];
  for (let i = 1; i <= steps; i += 1) {
    const a = raw[i - 1];
    const b = raw[i % steps];
    lengths.push(lengths[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = lengths[steps];
  const out: [number, number][] = [];
  let j = 0;
  for (let i = 0; i < count; i += 1) {
    const at = (i / count) * total;
    while (lengths[j + 1] < at) j += 1;
    const t = (at - lengths[j]) / (lengths[j + 1] - lengths[j]);
    const a = raw[j];
    const b = raw[(j + 1) % steps];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/**
 * The sole: a thin plate following the last's outline a few millimetres
 * proud of the upper, its rim rounded, wrapping a little up over the
 * upper's foot so the seam is a clean line; deeper under the heel, its
 * toe sprung up with the upper's. Built as rings round the outline, not
 * from the field, so its edges are exact.
 */
function soleGeometry(s: number, T: number) {
  const last = shoeLast(s, T);
  const N = 112;
  const outline = lastOutline(last, (T + 0.012) * s, s, N);
  const normals = outline.map((_, i) => {
    const a = outline[(i + N - 1) % N];
    const b = outline[(i + 1) % N];
    const tx = b[0] - a[0];
    const tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1;
    return [tz / l, -tx / l] as [number, number];
  });
  // Under the heel the sole is deeper: a stack of a few millimetres
  const bottom = (x: number) => {
    const t = Math.min(1, Math.max(0, (0.01 - x) / 0.05));
    return T - 0.0085 - 0.006 * t * t * (3 - 2 * t);
  };
  // The rim's section, top to bottom: out from the outline (m) and height,
  // `false` measured from the sole's top, `true` from its bottom
  const section: [number, number, boolean][] = [
    [-0.006, T + 0.0035, false],
    [-0.001, T + 0.0047, false],
    [0.0018, T + 0.0042, false],
    [0.0031, T + 0.0025, false],
    [0.0035, T + 0.0005, false],
    [0.0035, 0.003, true],
    [0.0028, 0.0011, true],
    [0.0012, 0.0002, true],
    [-0.002, 0, true],
  ];
  const positions: number[] = [];
  const index: number[] = [];
  for (const [o, y, fromBottom] of section)
    for (let i = 0; i < N; i += 1) {
      const x = outline[i][0] + normals[i][0] * o * s;
      const z = outline[i][1] + normals[i][1] * o * s;
      const h = fromBottom ? bottom(x / s) + y : y;
      positions.push(x, h * s, z);
    }
  for (let j = 0; j + 1 < section.length; j += 1)
    for (let i = 0; i < N; i += 1) {
      const a = j * N + i;
      const b = j * N + ((i + 1) % N);
      const c = a + N;
      const d = b + N;
      index.push(a, c, b, b, c, d);
    }
  // The underside: rings drawn in towards the middle, following the
  // heel's step down, so it is not one slanted fan
  const rim = (section.length - 1) * N;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < N; i += 1) {
    cx += positions[(rim + i) * 3] / N;
    cz += positions[(rim + i) * 3 + 2] / N;
  }
  const under = positions.length / 3;
  const rings = [1, 0.7, 0.4];
  for (const k of rings)
    for (let i = 0; i < N; i += 1) {
      const x = cx + (positions[(rim + i) * 3] - cx) * k;
      const z = cz + (positions[(rim + i) * 3 + 2] - cz) * k;
      positions.push(x, bottom(x / s) * s, z);
    }
  const centre = positions.length / 3;
  positions.push(cx, bottom(cx / s) * s, cz);
  for (let j = 0; j + 1 < rings.length; j += 1)
    for (let i = 0; i < N; i += 1) {
      const a = under + j * N + i;
      const b = under + j * N + ((i + 1) % N);
      index.push(a, a + N, b, b, a + N, b + N);
    }
  const last5 = under + (rings.length - 1) * N;
  for (let i = 0; i < N; i += 1)
    index.push(last5 + i, centre, last5 + ((i + 1) % N));
  for (let v = 0; v < positions.length; v += 3)
    positions[v + 1] += toeSpring(positions[v] / s) * s;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  orientOutward(g, new THREE.Vector3(0.075 * s, T * s, -0.004 * s));
  g.computeVertexNormals();
  return g;
}

/**
 * Turns a closed, consistently wound geometry's faces outward, if they
 * were wound inward: judged by its faces' summed normals dotted with the
 * way out from a point inside it
 */
function orientOutward(g: THREE.BufferGeometry, inside: THREE.Vector3) {
  const p = g.getAttribute('position');
  const index = g.getIndex()!;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let sum = 0;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(p, index.getX(i));
    b.fromBufferAttribute(p, index.getX(i + 1));
    c.fromBufferAttribute(p, index.getX(i + 2));
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    sum += n.dot(a.add(b).add(c).divideScalar(3).sub(inside));
  }
  if (sum >= 0) return;
  const array = index.array;
  for (let i = 0; i < array.length; i += 3) {
    const t = array[i + 1];
    array[i + 1] = array[i + 2];
    array[i + 2] = t;
  }
}

/**
 * A solid of revolution round +y from a profile of (radius, height)
 * points, its radius varied round it by `around(angle)`: a dial's knurl
 */
function revolve(
  profile: [number, number][],
  segments: number,
  around: (angle: number) => number = () => 1,
) {
  const positions: number[] = [];
  const index: number[] = [];
  for (const [r, y] of profile)
    for (let i = 0; i < segments; i += 1) {
      const a = (i / segments) * Math.PI * 2;
      const k = r > 0 ? around(a) : 1;
      positions.push(Math.cos(a) * r * k, y, Math.sin(a) * r * k);
    }
  for (let j = 0; j + 1 < profile.length; j += 1)
    for (let i = 0; i < segments; i += 1) {
      const a = j * segments + i;
      const b = j * segments + ((i + 1) % segments);
      index.push(a, b, a + segments, b, b + segments, a + segments);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  orientOutward(g, new THREE.Vector3(0, profile[0][1], 0));
  g.computeVertexNormals();
  return g;
}

/** A point of a field's surface near `p`, `lift` m off it, and its normal */
function onField(field: Sculpture, p: THREE.Vector3, lift = 0) {
  const e = 0.0002;
  const n = new THREE.Vector3();
  for (let i = 0; i < 8; i += 1) {
    const d = field.distance(p.x, p.y, p.z) - lift;
    n.set(
      field.distance(p.x + e, p.y, p.z) - field.distance(p.x - e, p.y, p.z),
      field.distance(p.x, p.y + e, p.z) - field.distance(p.x, p.y - e, p.z),
      field.distance(p.x, p.y, p.z + e) - field.distance(p.x, p.y, p.z - e),
    ).normalize();
    p.addScaledVector(n, -d);
  }
  return { at: p, normal: n };
}

/**
 * A BOA-style dial: a low knurled drum on a base, its cap in the accent
 * colour, standing on the upper along its normal
 */
function dialGeometry(s: number, at: THREE.Vector3, normal: THREE.Vector3) {
  const r = 0.0118 * s;
  const knurl = (a: number) => 1 + 0.045 * Math.pow(Math.cos(a * 8), 2);
  const body = revolve(
    [
      [r * 1.04, -0.002 * s],
      [r * 1.08, 0.0012 * s],
      [r * 1.02, 0.0022 * s],
      [r, 0.0028 * s],
      [r, 0.0062 * s],
      [r * 0.94, 0.0072 * s],
      [r * 0.72, 0.0077 * s],
      [r * 0.7, 0.0074 * s],
    ],
    48,
    (a) => (a >= 0 ? knurl(a) : 1),
  );
  // The knurl only on the drum: the base and the cap's rim round
  const p = body.getAttribute('position');
  for (let v = 0; v < p.count; v += 1) {
    const y = p.getY(v);
    if (y < 0.0025 * s || y > 0.0065 * s) {
      const x = p.getX(v);
      const z = p.getZ(v);
      const a = Math.atan2(z, x);
      const k = 1 / knurl(a);
      p.setXYZ(v, x * k, y, z * k);
    }
  }
  body.computeVertexNormals();
  const cap = revolve(
    [
      [r * 0.7, 0.0074 * s],
      [r * 0.66, 0.0079 * s],
      [r * 0.45, 0.0083 * s],
      [0, 0.0084 * s],
    ],
    32,
  );
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    normal,
  );
  const parts = [tagged(body, HARDWARE_TAG), tagged(cap, ACCENT_TAG)];
  for (const g of parts) {
    g.applyQuaternion(q);
    g.translate(at.x, at.y, at.z);
  }
  return parts;
}

/**
 * The left shoe, whole: the upper from the field, the sole, the dials and
 * their wires, the heel pad and the cleat with its bolts
 */
export function meshShoe(s: number, spindle: [number, number]) {
  const T = shoeSoleTop(spindle, s) / s;
  const [fx] = spindle;
  const field = sculptShoe(s, spindle);
  const upper = meshTagged(
    field,
    [-0.09 * s, (T - 0.01) * s, -0.07 * s],
    [0.24 * s, 0.05 * s, 0.065 * s],
    0.0041 * s,
    2,
  );
  const parts: THREE.BufferGeometry[] = [upper];
  parts.push(tagged(soleGeometry(s, T), SOLE_TAG));

  // Two dials on the outer side of the instep, each pulling a wire
  // across the tongue to two guides low on the inner side and back
  const V = (x: number, y: number, z: number) =>
    new THREE.Vector3(x * s, y * s, z * s);
  const dials = [
    { seed: V(0.052, T + 0.07, 0.03), x: 0.05, reach: 0.016, low: 0.052 },
    { seed: V(0.118, T + 0.044, 0.036), x: 0.112, reach: 0.014, low: 0.034 },
  ];
  for (const d of dials) {
    const { at, normal } = onField(field, d.seed.clone(), 0.0008 * s);
    parts.push(...dialGeometry(s, at, normal));
    const guides = [-1, 1].map(
      (side) =>
        onField(field, V(d.x + side * d.reach, T + d.low, -0.045), 0.0009 * s)
          .at,
    );
    // Dial to the first guide, along the inner side to the second, back
    const loop = [at, guides[0], guides[1], at];
    for (let k = 0; k + 1 < loop.length; k += 1) {
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i += 1) {
        const p = loop[k].clone().lerp(loop[k + 1], i / 14);
        points.push(onField(field, p, 0.0009 * s).at);
      }
      const wire = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(points),
        18,
        0.0007 * s,
        4,
      );
      parts.push(tagged(wire, HARDWARE_TAG));
    }
    // The guides: small moulded tabs the wire turns through
    for (const g of guides) {
      const { normal } = onField(field, g.clone(), 0);
      const tab = new THREE.CapsuleGeometry(0.0022 * s, 0.006 * s, 3, 8);
      tab.rotateZ(Math.PI / 2);
      tab.scale(1, 1, 0.55);
      tab.applyQuaternion(
        new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 0, 1),
          normal,
        ),
      );
      tab.translate(g.x, g.y, g.z);
      parts.push(tagged(tab, HARDWARE_TAG));
    }
  }

  // The heel pad, replaceable rubber under the deeper heel
  const pad = new THREE.CylinderGeometry(0.0155 * s, 0.0155 * s, 0.003 * s, 28);
  pad.scale(1.35, 1, 1);
  pad.translate(-0.048 * s, (T - 0.0145 - 0.0008) * s, 0.001 * s);
  parts.push(tagged(mergeVertices(pad), HARDWARE_TAG));

  // The cleat: a three-bolt triangle, its point forward, on the ball
  const cleat = new THREE.Shape();
  const corners: [number, number][] = [
    [0.04, 0],
    [-0.028, 0.036],
    [-0.028, -0.036],
  ];
  const round = 0.4;
  for (let i = 0; i < 3; i += 1) {
    const a = corners[(i + 2) % 3];
    const b = corners[i];
    const c = corners[(i + 1) % 3];
    const from: [number, number] = [
      b[0] + (a[0] - b[0]) * round * 0.5,
      b[1] + (a[1] - b[1]) * round * 0.5,
    ];
    const to: [number, number] = [
      b[0] + (c[0] - b[0]) * round * 0.5,
      b[1] + (c[1] - b[1]) * round * 0.5,
    ];
    if (i === 0) cleat.moveTo(from[0] * s, from[1] * s);
    else cleat.lineTo(from[0] * s, from[1] * s);
    cleat.quadraticCurveTo(b[0] * s, b[1] * s, to[0] * s, to[1] * s);
  }
  cleat.closePath();
  const depth = 0.0095 * s;
  const bevel = 0.0016 * s;
  const cleatGeometry = new THREE.ExtrudeGeometry(cleat, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 6,
  });
  cleatGeometry.rotateX(Math.PI / 2);
  cleatGeometry.translate(fx, (T - 0.0085 - 0.0005) * s - bevel, 0);
  parts.push(tagged(mergeVertices(cleatGeometry), HARDWARE_TAG));
  // Its three bolts, set into it
  for (const [bx, bz] of [
    [0.018, 0],
    [-0.012, 0.0215],
    [-0.012, -0.0215],
  ]) {
    const bolt = new THREE.CylinderGeometry(
      // Fine enough for the glove's cuff to end on a clean edge
      0.0027 * s,
      0.0038 * s,
      0.0016 * s,
      14,
    );
    bolt.translate(
      fx + bx * s,
      (T - 0.0085) * s - depth - 2 * bevel + 0.0006 * s,
      bz * s,
    );
    parts.push(tagged(mergeVertices(bolt), METAL_TAG));
  }

  const geometry = mergeGeometries(parts)!;
  // Which side is out: +1 here, turned by `mirrorZ` for the right shoe,
  // so the shader paints the outer side's panels on both
  const side = new Float32Array(geometry.getAttribute('position').count).fill(
    1,
  );
  geometry.setAttribute('side', new THREE.BufferAttribute(side, 1));
  return geometry;
}

/** Height of the sole's top over the ankle, m: the cleat clears the spindle */
export const shoeSoleTop = (spindle: [number, number], s: number) =>
  spindle[1] + 0.03 * s;

/** Mirrors a left-side geometry into the right's: z flipped, faces turned back */
export function mirrorZ(geometry: THREE.BufferGeometry) {
  const g = geometry.clone();
  g.scale(1, 1, -1);
  // A geometry that knows its outer side (the shoes) has it turned too
  const side = g.getAttribute('side');
  if (side) for (let v = 0; v < side.count; v += 1) side.setX(v, -side.getX(v));
  const index = g.getIndex()!;
  const array = index.array;
  for (let i = 0; i < array.length; i += 3) {
    const t = array[i + 1];
    array[i + 1] = array[i + 2];
    array[i + 2] = t;
  }
  index.needsUpdate = true;
  return g;
}

export function meshHand(s: number, gloved = true, radius = HOOD_RADIUS) {
  const geometry = meshTagged(
    sculptHand(s, gloved, radius),
    [-0.05 * s, -0.095 * s, -0.045 * s],
    [0.17 * s, 0.045 * s, 0.085 * s],
    // Fine enough for the glove's cuff to end on a clean edge
    0.0027 * s,
  );
  // The glove's edges, exact: a vertex on a finger is bare by how far it
  // is past that finger's cut, a smooth field whose middle is a clean line
  // across the triangles rather than their staircase
  const cuts = gloveCuts(radius);
  const position = geometry.getAttribute('position');
  const region = geometry.getAttribute('region') as THREE.BufferAttribute;
  // The ramp spans more than a cell: linear across each triangle
  const soft = 0.005 * s;
  for (let v = 0; v < position.count; v += 1) {
    const x = position.getX(v) / s;
    const y = position.getY(v) / s;
    const z = position.getZ(v) / s;
    for (const cut of cuts) {
      // On this finger: near its bones
      let near = Infinity;
      for (const [a, b] of cut.bone) {
        const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const t = Math.min(
          1,
          Math.max(
            0,
            ((x - a[0]) * ab[0] + (y - a[1]) * ab[1] + (z - a[2]) * ab[2]) /
              (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2),
          ),
        );
        near = Math.min(
          near,
          Math.hypot(
            x - a[0] - ab[0] * t,
            y - a[1] - ab[1] * t,
            z - a[2] - ab[2] * t,
          ),
        );
      }
      if (near > cut.reach) continue;
      const past =
        (x - cut.at[0]) * cut.along[0] +
        (y - cut.at[1]) * cut.along[1] +
        (z - cut.at[2]) * cut.along[2];
      // Region x is the bare skin; the others are cleared past the cut
      const bare = Math.min(1, Math.max(0, 0.5 + (past * s) / (2 * soft)));
      region.setXYZW(v, bare, region.getY(v) * (1 - bare), 0, region.getW(v));
      break;
    }
  }
  region.needsUpdate = true;
  geometry.translate(
    -WRIST_JOINT[0] * s,
    -WRIST_JOINT[1] * s,
    -WRIST_JOINT[2] * s,
  );
  return geometry;
}
