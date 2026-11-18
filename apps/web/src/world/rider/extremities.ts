import * as THREE from 'three';

import { meshTagged } from './head';
import {
  type Primitive,
  Sculpture,
  type Step,
  type Vec3,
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

export const HAND_REGION = { glove: 0, skin: 1, palm: 2 } as const;
export const SHOE_REGION = { upper: 0, accent: 1, sole: 2, dial: 3 } as const;

/**
 * The left hand round a hood, in the hand bone's frame (x along the hand,
 * y up off its back, z out to the left), the wrist at the origin. The
 * palm rests on the hood's top, the fingers wrap down its outer side and
 * round the lever, the thumb along the inside.
 */
export function sculptHand(s: number): Sculpture {
  const steps: Step[] = [];
  const add = (shape: Primitive, k: number, tag: number = HAND_REGION.glove) =>
    steps.push({ shape, k: k * s, tag });
  const P = (x: number, y: number, z: number): Vec3 => [x * s, y * s, z * s];
  // The wrist, running back into the forearm's cuff
  add(ellipsoid(P(-0.014, 0.002, 0), [0.03 * s, 0.019 * s, 0.026 * s]), 0);
  // The back of the hand: a soft dome, not a box, sloping to the knuckles
  add(
    ellipsoid(
      P(0.04, -0.002, 0.004),
      [0.05 * s, 0.017 * s, 0.039 * s],
      basisEuler(0.12, 0, -0.12),
    ),
    0.014,
    HAND_REGION.glove,
  );
  // The palm under it, on the hood's top
  add(
    ellipsoid(P(0.045, -0.014, 0.0), [0.042 * s, 0.012 * s, 0.032 * s]),
    0.012,
    HAND_REGION.palm,
  );
  // The heel of the hand, under the little finger
  add(
    ellipsoid(P(0.022, -0.012, 0.022), [0.028 * s, 0.014 * s, 0.016 * s]),
    0.01,
    HAND_REGION.palm,
  );
  // Fingers: four, index at the front, curling round the hood's outer side
  const axisY = -0.034;
  const R = 0.024;
  const fingers = [
    { x: 0.09, length: 1.0, r: 0.0079 },
    { x: 0.071, length: 1.08, r: 0.0082 },
    { x: 0.052, length: 1.02, r: 0.0079 },
    { x: 0.034, length: 0.86, r: 0.0071 },
  ];
  for (const f of fingers) {
    const at = (deg: number, grow = 1): Vec3 => {
      const a = (deg * Math.PI) / 180;
      return P(
        f.x - 0.004 * Math.cos(a),
        axisY + R * grow * Math.sin(a),
        R * grow * Math.cos(a) + 0.004,
      );
    };
    const angles = [80, 22, -36 * f.length, -84 * f.length];
    // The knuckle, melted into the hand's back
    add(sphere(at(angles[0], 1.08), f.r * 1.12 * s), 0.008);
    for (let j = 0; j < 3; j += 1)
      add(
        roundCone(
          at(angles[j], 1.08 - j * 0.04),
          at(angles[j + 1], 1.04 - j * 0.05),
          f.r * (1.0 - j * 0.1) * s,
          f.r * (0.9 - j * 0.12) * s,
        ),
        // Joints soft, but neighbouring fingers kept apart
        0.0016,
        // Fingerless gloves: the last two joints bare
        j === 0 ? HAND_REGION.glove : HAND_REGION.skin,
      );
  }
  // The thumb, along the hood's inside, its base a pad of the palm
  add(
    ellipsoid(P(0.018, -0.012, -0.022), [0.022 * s, 0.013 * s, 0.014 * s]),
    0.008,
    HAND_REGION.palm,
  );
  add(
    roundCone(
      P(0.02, -0.016, -0.028),
      P(0.048, -0.028, -0.032),
      0.0105 * s,
      0.0092 * s,
    ),
    0.004,
  );
  add(
    roundCone(
      P(0.048, -0.028, -0.032),
      P(0.072, -0.031, -0.026),
      0.009 * s,
      0.0078 * s,
    ),
    0.002,
    HAND_REGION.skin,
  );
  return new Sculpture(steps);
}

/**
 * The left road shoe in the foot bone's frame (x forward along the sole,
 * y up, z out to the left), the ankle at the origin, the pedal's spindle
 * under the ball of the foot
 */
export function sculptShoe(s: number, spindle: [number, number]): Sculpture {
  const steps: Step[] = [];
  const add = (shape: Primitive, k: number, tag: number = SHOE_REGION.upper) =>
    steps.push({ shape, k: k * s, tag });
  const carve = (
    shape: Primitive,
    k: number,
    tag: number = SHOE_REGION.upper,
  ) => steps.push({ shape, k: k * s, tag, carve: true });
  const P = (x: number, y: number, z: number): Vec3 => [x * s, y * s, z * s];
  const [fx] = spindle;
  const soleTop = shoeSoleTop(spindle, s) / s;
  // The upper: heel cup, a midfoot, a toe box narrowing to the front
  add(sphere(P(-0.03, soleTop + 0.035, 0.0), 0.04 * s), 0);
  add(
    ellipsoid(P(0.03, soleTop + 0.04, 0), [0.075 * s, 0.045 * s, 0.043 * s]),
    0.035,
  );
  add(
    ellipsoid(
      P(0.115, soleTop + 0.024, -0.004),
      [0.085 * s, 0.028 * s, 0.042 * s],
      basisEuler(0, 0.08, -0.08),
    ),
    0.035,
  );
  // The collar round the ankle, a little proud of the sock
  add(ellipsoid(P(-0.004, -0.006, 0), [0.05 * s, 0.03 * s, 0.043 * s]), 0.02);
  // Tongue and the strap across the forefoot, the accent colour
  add(
    intersect(
      [
        ellipsoid(
          P(0.085, soleTop + 0.03, -0.004),
          [0.03 * s, 0.031 * s, 0.047 * s],
          basisEuler(0, 0.08, -0.18),
        ),
        halfSpace(P(0.085, soleTop + 0.03, 0), [0, -1, 0]),
      ],
      0.003 * s,
    ),
    0.004,
    SHOE_REGION.accent,
  );
  // The dial on the tongue, its cable housing
  add(
    roundCone(
      P(0.035, soleTop + 0.078, 0.01),
      P(0.037, soleTop + 0.088, 0.012),
      0.016 * s,
      0.014 * s,
    ),
    0.004,
    SHOE_REGION.dial,
  );
  // The heel's reflective tab
  add(
    roundBox(
      P(-0.07, soleTop + 0.035, 0),
      [0.004 * s, 0.022 * s, 0.014 * s],
      0.003 * s,
    ),
    0.008,
    SHOE_REGION.accent,
  );
  // The sole: stiff, flat, its outline the foot's, a lip round the upper
  const footprint = ellipsoid(P(0.045, soleTop, -0.003), [
    0.13 * s,
    0.6 * s,
    0.047 * s,
  ]);
  add(
    intersect(
      [
        footprint,
        halfSpace(P(0, soleTop - 0.012, 0), [0, -1, 0]),
        halfSpace(P(0, soleTop + 0.002, 0), [0, 1, 0]),
      ],
      0.004 * s,
    ),
    0.004,
    SHOE_REGION.sole,
  );
  // Vents through the sole under the toes
  for (const x of [0.15, 0.165])
    carve(
      capsule(
        P(x, soleTop - 0.012, -0.012),
        P(x, soleTop - 0.012, 0.006),
        0.003 * s,
      ),
      0.002,
      SHOE_REGION.dial,
    );
  // The cleat, on the spindle
  add(
    roundBox(
      P(fx / s, soleTop - 0.016, 0),
      [0.032 * s, 0.006 * s, 0.03 * s],
      0.004 * s,
    ),
    0.003,
    SHOE_REGION.dial,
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

export function meshHand(s: number) {
  return meshTagged(
    sculptHand(s),
    [-0.06 * s, -0.08 * s, -0.06 * s],
    [0.13 * s, 0.04 * s, 0.07 * s],
    0.003 * s,
  );
}

export function meshShoe(s: number, spindle: [number, number]) {
  return meshTagged(
    sculptShoe(s, spindle),
    [-0.1 * s, -0.13 * s, -0.07 * s],
    [0.23 * s, 0.05 * s, 0.07 * s],
    0.0038 * s,
  );
}
