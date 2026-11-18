import * as THREE from 'three';

import { meshTagged } from './head';
import {
  type Primitive,
  Sculpture,
  type Step,
  type Vec3,
  basisAlong,
  basisEuler,
  capsule,
  ellipsoid,
  halfSpace,
  intersect,
  roundBox,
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
const FOREARM: Vec3 = [-0.775, 0.577, 0.259];
const FOREARM_FRONT: Vec3 = [0.491, 0.807, -0.328];

/** The fingers' layout on the hood, for a 1.78 m rider */
const FINGERS = [
  { z: 0.006, back: 0.002, lengths: [0.039, 0.023, 0.018], r: 0.0092 },
  { z: 0.0245, back: 0.0, lengths: [0.043, 0.026, 0.019], r: 0.0095 },
  { z: 0.0425, back: 0.003, lengths: [0.041, 0.025, 0.019], r: 0.009 },
  { z: 0.0585, back: 0.011, lengths: [0.031, 0.019, 0.017], r: 0.008 },
];
const FINGER_ANGLES = [-32, -92, -102].map((d) => (d * Math.PI) / 180);
const THUMB: Vec3[] = [
  [0.02, -0.026, -0.022],
  [0.054, -0.042, -0.02],
  [0.082, -0.054, -0.014],
  [0.101, -0.06, -0.007],
];
const THUMB_R = [0.0118, 0.0102, 0.0092, 0.0082];

/** Each finger's joints, knuckle to tip, for a 1.78 m rider */
function fingerJoints(): Vec3[][] {
  return FINGERS.map((f, i) => {
    // The little finger's knuckle lower: the knuckles follow the hand's arch
    const drop = i === 3 ? 0.006 : i === 2 ? 0.002 : 0;
    const joints: Vec3[] = [[0.108 - f.back, -0.006 - drop, f.z]];
    for (let j = 0; j < 3; j += 1) {
      const at = joints[j];
      joints.push([
        at[0] + Math.cos(FINGER_ANGLES[j]) * f.lengths[j],
        at[1] + Math.sin(FINGER_ANGLES[j]) * f.lengths[j],
        at[2],
      ]);
    }
    return joints;
  });
}

/**
 * Where a fingerless glove stops: on each finger halfway along its first
 * phalanx, on the thumb at its last joint. Each cut: a point on it, the
 * finger's direction there (bare beyond), how far round the finger it
 * reaches, and the finger's bone, to know which finger a point is on.
 */
function gloveCuts(): {
  at: Vec3;
  along: Vec3;
  reach: number;
  bone: [Vec3, Vec3][];
}[] {
  const unit = (a: Vec3, b: Vec3): Vec3 => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
  };
  const fingers = fingerJoints().map((joints, i) => ({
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
    at: THUMB[2],
    along: unit(THUMB[2], THUMB[3]),
    reach: THUMB_R[2] * 1.8,
    bone: [
      [THUMB[1], THUMB[2]] as [Vec3, Vec3],
      [THUMB[2], THUMB[3]] as [Vec3, Vec3],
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
export function sculptHand(s: number, gloved = true): Sculpture {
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
  fingerJoints().forEach((joints, i) => {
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
  nail(THUMB[2], THUMB[3], THUMB_R[3], [0, 0.5, -1]);
  for (let j = 0; j < 3; j += 1)
    add(
      roundCone(
        P(...THUMB[j]),
        P(...THUMB[j + 1]),
        THUMB_R[j] * s,
        THUMB_R[j + 1] * s,
      ),
      j === 0 ? 0.01 : 0.002,
    );
  return new Sculpture(steps);
}

/**
 * The left road shoe in the foot bone's frame (x forward along the sole,
 * y up, z out to the left: the outer side), the ankle at the origin, the
 * pedal's spindle under the ball of the foot. As a modern road shoe: a
 * last with a narrow heel, a broad forefoot and a toe box turning to the
 * big toe; a stiff sole a centimetre thick, its toe sprung up; an outer
 * heel cup; a strap over the forefoot and a dial on the instep; a padded
 * collar; a three-bolt cleat under the ball. About 28 cm long for a
 * 1.78 m rider.
 */
export function sculptShoe(s: number, spindle: [number, number]): Sculpture {
  const steps: Step[] = [];
  const P = (x: number, y: number, z: number): Vec3 => [x * s, y * s, z * s];
  const R = (x: number, y: number, z: number): Vec3 => [x * s, y * s, z * s];
  const [fx] = spindle;
  const T = shoeSoleTop(spindle, s) / s;
  // The toe springs up off the ground, over its last few centimetres
  const spring = (x: number) => {
    const t = Math.min(1, Math.max(0, (x / s - 0.13) / 0.085));
    return 0.014 * s * t * t;
  };
  const add = (shape: Primitive, k: number, tag: number = SHOE_REGION.upper) =>
    steps.push({ shape: lifted(shape, spring, 0.015 * s), k: k * s, tag });
  const carve = (shape: Primitive, k: number, tag: number) =>
    steps.push({
      shape: lifted(shape, spring, 0.015 * s),
      k: k * s,
      tag,
      carve: true,
    });
  // The last: heel, midfoot, forefoot and toe, the big toe's side inside
  const last = blend(
    [
      ellipsoid(P(-0.031, T + 0.044, 0.002), R(0.039, 0.049, 0.031)),
      ellipsoid(P(0.045, T + 0.042, -0.002), R(0.075, 0.046, 0.037)),
      ellipsoid(P(0.122, T + 0.025, -0.006), R(0.064, 0.027, 0.043)),
      // The toe box: low and tapering, turned towards the big toe
      ellipsoid(
        P(0.176, T + 0.016, -0.012),
        R(0.046, 0.016, 0.03),
        basisEuler(0, 0.22, 0),
      ),
    ],
    0.03 * s,
  );
  // The upper: the last above the sole, cut at the collar's line (high
  // at the heel, lower over the instep where the tongue is)
  add(
    intersect(
      [
        last,
        halfSpace(P(0, T, 0), [0, -1, 0]),
        halfSpace(P(0, T + 0.08, 0), [0.14, 1, 0]),
      ],
      0.006 * s,
    ),
    0,
  );
  // The tongue, padded, over the instep up to the ankle's front
  add(
    ellipsoid(
      P(0.046, T + 0.072, -0.002),
      R(0.05, 0.016, 0.027),
      basisEuler(0, 0, 0.32),
    ),
    0.008,
  );
  // The opening round the ankle, its collar padded and lined
  carve(
    ellipsoid(P(-0.014, T + 0.102, 0.0), R(0.042, 0.032, 0.029)),
    0.008,
    SHOE_REGION.lining,
  );
  // The outer heel cup: a low, stiff counter round the back of the heel
  add(
    intersect(
      [
        ellipsoid(P(-0.032, T + 0.036, 0.002), R(0.042, 0.04, 0.034)),
        halfSpace(P(-0.04, 0, 0), [1, 0, 0]),
        halfSpace(P(0, T + 0.04, 0), [0.45, 1, 0]),
        halfSpace(P(0, T, 0), [0, -1, 0]),
      ],
      0.004 * s,
    ),
    0.002,
  );
  // The straps: one across the forefoot, one over the instep carrying
  // the dial. Each a solid band three millimetres proud of the upper,
  // over the top from low on the inner side to its buckle on the outer
  const proud: Primitive = {
    centre: last.centre,
    radius: last.radius + 0.004 * s,
    distance: (x, y, z) => last.distance(x, y, z) - 0.0032 * s,
  };
  const strap = (x: number, width: number, lean: number): Primitive => {
    const n: Vec3 = [1, 0, lean];
    return intersect(
      [
        proud,
        halfSpace(P(x + width / 2, 0, 0), n),
        halfSpace(P(x - width / 2, 0, 0), [-n[0], -n[1], -n[2]]),
        // Sewn in low on the inner side, ending mid-height on the outer
        halfSpace(P(0, T + 0.024, 0), [0, -1, 0.25]),
        halfSpace(P(0, T + 0.012, 0), [0, -1, 0]),
      ],
      0.0015 * s,
    );
  };
  add(strap(0.112, 0.02, -0.45), 0.001, SHOE_REGION.upper);
  add(strap(0.056, 0.022, -0.3), 0.001, SHOE_REGION.upper);
  // The forefoot strap's buckle on the outer side
  add(
    roundBox(
      P(0.104, T + 0.036, 0.04),
      R(0.011, 0.006, 0.004),
      0.002 * s,
      basisEuler(0.75, 0.45, 0),
    ),
    0.001,
    SHOE_REGION.hardware,
  );
  // The dial, a flat knurled disc on the instep strap's outer top
  const dialAt: Vec3 = [0.056, T + 0.08, 0.019];
  const dialOut: Vec3 = [0.12, 0.8, 0.55];
  const dl = Math.hypot(...dialOut);
  add(
    roundCone(
      P(...dialAt),
      P(
        dialAt[0] + (dialOut[0] / dl) * 0.005,
        dialAt[1] + (dialOut[1] / dl) * 0.005,
        dialAt[2] + (dialOut[2] / dl) * 0.005,
      ),
      0.0128 * s,
      0.012 * s,
    ),
    0.001,
    SHOE_REGION.hardware,
  );
  // The sole: the last's outline at its widest, a little proud of the
  // upper all round, a centimetre thick
  const outline: Primitive = {
    centre: last.centre,
    radius: last.radius + 0.01 * s,
    // A prism with rounded edges: no stair-steps round its rim
    distance: (x, y, z) => {
      const r = 0.0055 * s;
      const a = last.distance(x, T * s + 0.02 * s, z) - 0.0035 * s + r;
      const b = Math.abs(y - (T - 0.0025) * s) - 0.0095 * s + r;
      return (
        Math.hypot(Math.max(a, 0), Math.max(b, 0)) +
        Math.min(Math.max(a, b), 0) -
        r
      );
    },
  };
  add(outline, 0.003, SHOE_REGION.sole);
  // Rubber pads under the heel and the toe
  add(
    roundBox(P(-0.046, T - 0.011, 0.001), R(0.02, 0.0035, 0.022), 0.003 * s),
    0.002,
    SHOE_REGION.hardware,
  );
  add(
    roundBox(P(0.19, T - 0.011, -0.01), R(0.012, 0.0035, 0.018), 0.003 * s),
    0.002,
    SHOE_REGION.hardware,
  );
  // A vent through the sole under the toes
  carve(
    capsule(
      P(0.158, T - 0.012, -0.014),
      P(0.158, T - 0.012, 0.004),
      0.0035 * s,
    ),
    0.002,
    SHOE_REGION.hardware,
  );
  // The cleat: a three-bolt triangle, point forward, on the ball
  add(
    intersect(
      [
        halfSpace(P(fx / s + 0.042, 0, 0), [1, 0, 0.62]),
        halfSpace(P(fx / s + 0.042, 0, 0), [1, 0, -0.62]),
        halfSpace(P(fx / s - 0.034, 0, 0), [-1, 0, 0]),
        halfSpace(P(0, T - 0.01, 0), [0, 1, 0]),
        halfSpace(P(0, T - 0.021, 0), [0, -1, 0]),
        // Bounded, so the sculpture knows where it is
        sphere(P(fx / s, T - 0.015, 0), 0.06 * s),
      ],
      0.004 * s,
    ),
    0.002,
    SHOE_REGION.hardware,
  );
  return new Sculpture(steps);
}

/** Height of the sole's top over the ankle, m: the cleat clears the spindle */
export const shoeSoleTop = (spindle: [number, number], s: number) =>
  spindle[1] + 0.03 * s;

/** Mirrors a left-side geometry into the right's: z flipped, faces turned back */
export function mirrorZ(geometry: THREE.BufferGeometry) {
  const g = geometry.clone();
  g.scale(1, 1, -1);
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

export function meshHand(s: number, gloved = true) {
  const geometry = meshTagged(
    sculptHand(s, gloved),
    [-0.05 * s, -0.095 * s, -0.045 * s],
    [0.17 * s, 0.045 * s, 0.085 * s],
    0.0036 * s,
  );
  // The glove's edges, exact: a vertex on a finger is bare by how far it
  // is past that finger's cut, a smooth field whose middle is a clean line
  // across the triangles rather than their staircase
  const cuts = gloveCuts();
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

export function meshShoe(s: number, spindle: [number, number]) {
  return meshTagged(
    sculptShoe(s, spindle),
    [-0.09 * s, -0.1 * s, -0.07 * s],
    [0.24 * s, 0.05 * s, 0.065 * s],
    0.0044 * s,
    // Relaxed twice: the sole's rim stays a curve, not stairs
    2,
  );
}
