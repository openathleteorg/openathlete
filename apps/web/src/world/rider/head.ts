import * as THREE from 'three';

import { helmetVolume } from './gear';
import { meshField } from './mesher';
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
  shell,
  sphere,
} from './sdf';
import type { FacialHair, HairStyle, HelmetStyle } from './spec';

/**
 * The head and what goes on it, sculpted at a few millimetres: the face
 * the camera sees most. In the head bone's frame: x forward (the face), y
 * up, z the left ear; the origin is the top of the neck. All sizes are for
 * a 0.265 m head (chin to crown) and scaled by `k`.
 *
 * Cartoon proportions in the way of the stylised-realistic riders of
 * Zwift: a full cranium, large readable eyes set in real sockets with
 * lids over them, a defined nose, full lips, the jaw and cheeks of each
 * face variant.
 */

/** Regions of the head's surface, read by its shader */
export const HEAD_REGION = {
  skin: 0,
  lips: 1,
  brow: 2,
  earInner: 3,
  nostril: 4,
} as const;

/** One face: the shape of the jaw, the cheeks, the nose, the eyes */
interface Face {
  jaw: number;
  chin: number;
  cheek: number;
  nose: number;
  noseTip: number;
  eye: number;
  lips: number;
  brow: number;
  /** Forehead slope: 0 upright, 1 sloping */
  forehead: number;
}

const FACES: Face[] = [
  {
    jaw: 1,
    chin: 1,
    cheek: 1,
    nose: 1,
    noseTip: 1,
    eye: 1,
    lips: 1,
    brow: 1,
    forehead: 0.3,
  },
  {
    jaw: 1.12,
    chin: 1.15,
    cheek: 0.9,
    nose: 1.15,
    noseTip: 0.9,
    eye: 0.92,
    lips: 0.85,
    brow: 1.2,
    forehead: 0.5,
  },
  {
    jaw: 0.88,
    chin: 0.85,
    cheek: 1.12,
    nose: 0.85,
    noseTip: 1.1,
    eye: 1.1,
    lips: 1.15,
    brow: 0.85,
    forehead: 0.15,
  },
  {
    jaw: 1.05,
    chin: 0.95,
    cheek: 1.18,
    nose: 1.0,
    noseTip: 1.25,
    eye: 1.0,
    lips: 1.1,
    brow: 1.0,
    forehead: 0.4,
  },
  {
    jaw: 0.95,
    chin: 1.2,
    cheek: 0.95,
    nose: 1.25,
    noseTip: 0.85,
    eye: 0.95,
    lips: 0.9,
    brow: 1.1,
    forehead: 0.6,
  },
  {
    jaw: 0.92,
    chin: 0.9,
    cheek: 1.05,
    nose: 0.9,
    noseTip: 1.0,
    eye: 1.15,
    lips: 1.05,
    brow: 0.9,
    forehead: 0.2,
  },
];

export const FACE_COUNT = FACES.length;

export const faceOf = (index: number) =>
  FACES[((index % FACES.length) + FACES.length) % FACES.length];

/** Where the eyes are, and how big, for a face */
export function eyes(index: number, k: number) {
  const f = faceOf(index);
  const r = 0.019 * k * f.eye;
  return {
    radius: r,
    centres: [1, -1].map(
      (side) => new THREE.Vector3(0.089 * k, 0.081 * k, side * 0.035 * k),
    ) as [THREE.Vector3, THREE.Vector3],
  };
}

/** The cranium: hair and helmets are shaped round it */
export const cranium = (k: number): { c: Vec3; r: Vec3 } => ({
  c: [-0.004 * k, 0.108 * k, 0],
  r: [0.112 * k, 0.106 * k, 0.092 * k],
});

export const scaled = (v: Vec3, k: number): Vec3 => [
  v[0] * k,
  v[1] * k,
  v[2] * k,
];

export function sculptHead(
  index: number,
  k: number,
  neckBase: Vec3,
  girth: number,
): Sculpture {
  const f = faceOf(index);
  const steps: Step[] = [];
  const add = (
    shape: Primitive,
    k0: number,
    tag: number = HEAD_REGION.skin,
    exact?: number,
  ) =>
    steps.push({
      shape,
      k: k0 * k,
      tag,
      exact: exact === undefined ? undefined : exact * k,
    });
  const carve = (
    shape: Primitive,
    k0: number,
    tag: number = HEAD_REGION.skin,
  ) => steps.push({ shape, k: k0 * k, tag, carve: true });
  const P = (x: number, y: number, z: number): Vec3 => [x * k, y * k, z * k];
  const S = (x: number, y: number, z: number): Vec3 => [x * k, y * k, z * k];

  // The cranium, its forehead a little sloped for some faces
  const head = cranium(k);
  add(ellipsoid(head.c, head.r, basisEuler(0, 0, f.forehead * 0.12)), 0);
  // The face's mass, from the brow to the upper lip
  add(ellipsoid(P(0.046, 0.064, 0), S(0.068, 0.078, 0.066 * f.cheek)), 0.03);
  // The jaw, short and square-ish, and the chin
  add(ellipsoid(P(0.05, 0.018, 0), S(0.058, 0.042, 0.054 * f.jaw)), 0.035);
  add(
    ellipsoid(
      P(0.084 + 0.005 * (f.chin - 1), -0.012 - 0.004 * (f.chin - 1), 0),
      S(0.026, 0.024 * f.chin, 0.03 * f.jaw),
    ),
    0.022,
  );
  // The jaw's angle under each ear
  for (const z of [1, -1])
    add(
      ellipsoid(P(0.006, 0.026, z * 0.054 * f.jaw), S(0.032, 0.034, 0.022)),
      0.03,
    );
  // Cheekbones, high under the eyes
  for (const z of [1, -1])
    add(sphere(P(0.075, 0.057, z * 0.044), 0.024 * k * f.cheek), 0.028);
  // Brow ridge
  add(capsule(P(0.093, 0.104, -0.04), P(0.093, 0.104, 0.04), 0.018 * k), 0.028);

  // The eyes in their sockets, lids over them
  const eye = eyes(index, k);
  for (const c of eye.centres) {
    const centre: Vec3 = [c.x, c.y, c.z];
    const outward = Math.sign(c.z);
    carve(sphere(centre, eye.radius + 0.0024 * k), 0.005);
    // Upper lid: a cap of a sphere a little larger than the eye, above a
    // line falling gently to the outer corner
    add(
      intersect(
        [
          sphere(centre, eye.radius + 0.0026 * k),
          halfSpace(
            [c.x, c.y + eye.radius * 0.58, c.z],
            [-0.22, -1, outward * -0.1],
          ),
        ],
        0.0018 * k,
      ),
      0.004,
    );
    // The crease above it
    carve(
      intersect(
        [
          shell(
            sphere(
              [c.x - 0.002 * k, c.y + 0.003 * k, c.z],
              eye.radius + 0.004 * k,
            ),
            0.0012 * k,
          ),
          halfSpace([c.x, c.y + eye.radius * 0.72, c.z], [0, -1, 0]),
        ],
        0.001 * k,
      ),
      0.0015,
    );
    // Lower lid, a thin rim
    add(
      intersect(
        [
          sphere(centre, eye.radius + 0.0016 * k),
          halfSpace([c.x, c.y - eye.radius * 0.76, c.z], [-0.25, 1, 0]),
        ],
        0.0015 * k,
      ),
      0.003,
    );
    // Brows: an arch on the brow ridge, thick at the inner end
    const inner = c.z - outward * 0.017 * k;
    const middle = c.z + outward * 0.004 * k;
    const outer = c.z + outward * 0.021 * k;
    const by = c.y + 0.026 * k * f.brow;
    const bx = c.x + 0.0265 * k;
    add(
      roundCone(
        [bx, by - 0.001 * k, inner],
        [bx - 0.001 * k, by + 0.0035 * k, middle],
        0.0042 * k,
        0.0036 * k,
      ),
      0.0025,
      HEAD_REGION.brow,
      0.0011,
    );
    add(
      roundCone(
        [bx - 0.001 * k, by + 0.0035 * k, middle],
        [bx - 0.009 * k, by - 0.002 * k, outer],
        0.0036 * k,
        0.0022 * k,
      ),
      0.0025,
      HEAD_REGION.brow,
      0.0011,
    );
  }

  // The nose: bridge, tip, wings, nostrils
  const nx = 0.008 * (f.nose - 1);
  add(
    roundCone(
      P(0.109, 0.092, 0),
      P(0.13 + nx, 0.054, 0),
      0.0075 * k,
      0.0098 * k * f.noseTip,
    ),
    0.012,
  );
  add(sphere(P(0.13 + nx, 0.051, 0), 0.0115 * k * f.noseTip), 0.007);
  for (const z of [1, -1]) {
    add(sphere(P(0.119, 0.046, z * 0.0122), 0.0082 * k), 0.006);
    carve(
      sphere(P(0.128 + nx, 0.0405, z * 0.0066), 0.0034 * k),
      0.003,
      HEAD_REGION.nostril,
    );
  }

  // The mouth: lips, the line between, the corners tucked in
  const l = f.lips;
  add(
    ellipsoid(
      P(0.108, 0.0285, 0),
      S(0.0075, 0.0048 * l, 0.019),
      basisEuler(0, 0, 0.3),
    ),
    0.005,
    HEAD_REGION.lips,
  );
  add(
    ellipsoid(
      P(0.105, 0.0175, 0),
      S(0.0082, 0.006 * l, 0.017),
      basisEuler(0, 0, -0.25),
    ),
    0.005,
    HEAD_REGION.lips,
  );
  carve(
    capsule(P(0.116, 0.0232, -0.017), P(0.116, 0.0232, 0.017), 0.0014 * k),
    0.0025,
    HEAD_REGION.lips,
  );
  for (const z of [1, -1])
    carve(sphere(P(0.104, 0.0235, z * 0.021), 0.0028 * k), 0.005);
  // The groove from the nose to the lip
  carve(capsule(P(0.124, 0.034, 0), P(0.125, 0.043, 0), 0.0022 * k), 0.003);

  // Ears: a shell with its bowl carved, the lobe below
  for (const z of [1, -1]) {
    const b = basisEuler(0, z * 0.35, 0.15);
    add(
      ellipsoid(P(-0.006, 0.072, z * 0.086), S(0.025, 0.033, 0.0095), b),
      0.012,
    );
    carve(
      ellipsoid(P(-0.002, 0.074, z * 0.095), S(0.015, 0.021, 0.0075), b),
      0.006,
      HEAD_REGION.earInner,
    );
    add(sphere(P(0.0, 0.046, z * 0.086), 0.0075 * k), 0.006);
  }

  // The neck, down into the torso
  add(
    roundCone(
      P(-0.02, 0.025, 0),
      neckBase,
      0.044 * k * girth,
      0.05 * k * girth,
    ),
    0.03,
  );
  return new Sculpture(steps);
}

/** A sculpture's mesh, each vertex tagged with its region */
export function meshTagged(
  sculpture: Sculpture,
  min: Vec3,
  max: Vec3,
  cell: number,
  relax = 1,
) {
  const geometry = meshField(sculpture, { min, max, cell, relax });
  const position = geometry.getAttribute('position');
  // One-hot over regions 1 to 4 (0 is what is left): interpolated across a
  // triangle, a region's edge is a soft line rather than the grid's steps
  const region = new Float32Array(position.count * 4);
  for (let v = 0; v < position.count; v += 1) {
    const tag = sculpture.tag(
      position.getX(v),
      position.getY(v),
      position.getZ(v),
    );
    if (tag >= 1 && tag <= 4) region[v * 4 + tag - 1] = 1;
  }
  geometry.setAttribute('region', new THREE.BufferAttribute(region, 4));
  return geometry;
}

export function meshHead(
  index: number,
  k: number,
  neckBase: Vec3,
  girth: number,
) {
  const sculpture = sculptHead(index, k, neckBase, girth);
  return meshTagged(
    sculpture,
    [
      Math.min(-0.14 * k, neckBase[0] - 0.08 * k),
      Math.min(-0.1 * k, neckBase[1] - 0.08 * k),
      -0.13 * k,
    ],
    [0.18 * k, 0.23 * k, 0.13 * k],
    0.0042 * k,
  );
}

/** An eyeball, its pupil looking along +x */
export function eyeGeometry(radius: number) {
  const g = new THREE.SphereGeometry(radius, 40, 28);
  g.rotateZ(-Math.PI / 2);
  return g;
}

// Hair --------------------------------------------------------------------

/**
 * A hair style, sculpted round the cranium: a cap above the hairline and
 * clumps for its volume, cut back wherever a helmet sits
 */
export function sculptHair(
  style: HairStyle,
  helmet: HelmetStyle,
  k: number,
  seed = 1,
): Sculpture | null {
  if (style === 'bald' || style === 'buzz') return null;
  const head = cranium(k);
  const steps: Step[] = [];
  const add = (shape: Primitive, k0: number) =>
    steps.push({ shape, k: k0 * k, tag: 0 });
  const P = (x: number, y: number, z: number): Vec3 => [x * k, y * k, z * k];
  let random = seed * 9301 + 49297;
  const rand = () => {
    random = (random * 9301 + 49297) % 233280;
    return random / 233280;
  };
  const thick = style === 'curly' ? 0.024 : style === 'messy' ? 0.014 : 0.01;
  // The cap: the cranium grown by the hair's thickness, above a hairline
  // over the forehead, round the temples and above the ears
  const cap = ellipsoid(head.c, [
    head.r[0] + thick * k,
    head.r[1] + thick * k,
    head.r[2] + thick * k,
  ]);
  const hairline = halfSpace(P(0.0, 0.1, 0), [0.62, -1, 0]);
  const nape = halfSpace(P(0, 0.025, 0), [0.3, -1, 0]);
  add(intersect([cap, hairline, nape], 0.012 * k), 0);
  // Volume: locks over the crown and sides
  const clumps = style === 'curly' ? 60 : style === 'messy' ? 22 : 9;
  for (let i = 0; i < clumps; i += 1) {
    const u = rand() * Math.PI * 2;
    const v = 0.15 + rand() * 0.75;
    const dir = new THREE.Vector3(
      Math.cos(u) * Math.sin(v * Math.PI * 0.6) * 0.95,
      Math.cos(v * Math.PI * 0.6),
      Math.sin(u) * Math.sin(v * Math.PI * 0.6),
    );
    // Not over the face
    if (dir.x > 0.55 && dir.y < 0.75) continue;
    const r =
      (style === 'curly' ? 0.022 : style === 'messy' ? 0.026 : 0.03) *
      k *
      (0.8 + rand() * 0.4);
    // Sunk into the cap: each clump only swells it, a lock not a lump
    const sink = style === 'curly' ? thick * k * 0.4 : -r * 0.55;
    const c: Vec3 = [
      head.c[0] + dir.x * (head.r[0] + sink),
      head.c[1] + dir.y * (head.r[1] + sink),
      head.c[2] + dir.z * (head.r[2] + sink),
    ];
    if (c[1] < 0.06 * k && c[0] > -0.02 * k) continue;
    add(sphere(c, r), style === 'curly' ? 0.006 : 0.03);
  }
  // A fringe swept to one side for the short and messy cuts
  if (style === 'short' || style === 'messy')
    add(
      ellipsoid(
        P(0.085, 0.165, 0.02),
        scaled([0.04, 0.022, 0.06], k),
        basisEuler(0.3, 0, -0.5),
      ),
      0.02,
    );
  if (style === 'ponytail') {
    add(sphere(P(-0.105, 0.09, 0), 0.02 * k), 0.01);
    add(
      roundCone(P(-0.11, 0.085, 0), P(-0.16, -0.02, 0), 0.026 * k, 0.012 * k),
      0.015,
    );
    add(
      roundCone(P(-0.16, -0.02, 0), P(-0.15, -0.09, 0), 0.012 * k, 0.005 * k),
      0.012,
    );
  }
  if (style === 'bun') add(sphere(P(-0.112, 0.07, 0), 0.034 * k), 0.012);
  if (style === 'long') {
    // Falling behind the neck to the shoulders
    add(
      roundBox(
        P(-0.085, -0.02, 0),
        scaled([0.035, 0.1, 0.08], k),
        0.03 * k,
        basisEuler(0, 0, 0.35),
      ),
      0.04,
    );
    for (const z of [1, -1])
      add(
        roundCone(
          P(-0.03, 0.06, z * 0.088),
          P(-0.07, -0.08, z * 0.07),
          0.02 * k,
          0.012 * k,
        ),
        0.03,
      );
  }
  const helmetShape = helmetVolume(helmet, k);
  if (helmetShape)
    steps.push({ shape: helmetShape, k: 0.003 * k, tag: 0, carve: true });
  return new Sculpture(steps);
}

/** Moustache or beard, the hair's colour */
export function sculptFacialHair(
  kind: FacialHair,
  index: number,
  k: number,
): Sculpture | null {
  if (kind === 'none' || kind === 'stubble') return null;
  const f = faceOf(index);
  const steps: Step[] = [];
  const add = (shape: Primitive, k0: number) =>
    steps.push({ shape, k: k0 * k, tag: 0 });
  const P = (x: number, y: number, z: number): Vec3 => [x * k, y * k, z * k];
  // The moustache over the upper lip, thicker in the middle
  add(
    roundCone(P(0.122, 0.027, -0.025), P(0.13, 0.03, 0), 0.0055 * k, 0.008 * k),
    0.006,
  );
  add(
    roundCone(P(0.13, 0.03, 0), P(0.122, 0.027, 0.025), 0.008 * k, 0.0055 * k),
    0.006,
  );
  if (kind === 'beard') {
    // Round the jaw and the chin, leaving the lips clear
    add(
      ellipsoid(P(0.083, -0.025, 0), scaled([0.04, 0.035, 0.048 * f.jaw], k)),
      0.012,
    );
    for (const z of [1, -1])
      add(
        roundCone(
          P(0.09, -0.01, z * 0.04),
          P(0.015, 0.045, z * 0.068 * f.jaw),
          0.016 * k,
          0.012 * k,
        ),
        0.015,
      );
    // Clear the mouth
    steps.push({
      shape: ellipsoid(P(0.12, 0.012, 0), scaled([0.02, 0.016, 0.03], k)),
      k: 0.004 * k,
      tag: 0,
      carve: true,
    });
  }
  return new Sculpture(steps);
}

// Helmets -----------------------------------------------------------------

/** The neck base, in the head bone's frame, from the rest pose */
export const neckBaseFrom = (
  neckTop: THREE.Vector3,
  base: THREE.Vector3,
): Vec3 => [base.x - neckTop.x, base.y - neckTop.y, base.z - neckTop.z];
