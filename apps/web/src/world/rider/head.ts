import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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
  roundCone,
  smin,
  sphere,
  torus,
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
  /** The ears (their own meshes, see `earGeometry`): no scalp paint */
  ear: 1,
  brow: 2,
  /** The ears' bowls and the nostrils: skin in shade, a little rosier */
  earInner: 3,
  /** Lashes (their own meshes): the darkest */
  lash: 4,
} as const;

/**
 * One face. Each number scales a feature of the average face (1); the
 * variants differ the way faces do (a broad jaw or a narrow one, a long
 * straight nose or a short one, deep-set or wide-open eyes, full or thin
 * lips, heavy or fine brows) yet keep the same proportions: the eyes
 * halfway down the head, the face in three equal thirds from the hairline
 * to the brow, the nose's base and the chin.
 */
export interface Face {
  /** Width of the jaw at its angles */
  jaw: number;
  /** How far the chin comes forward and down */
  chin: number;
  /** Fullness of the cheeks */
  cheek: number;
  /** Cheekbones: how much they stand out */
  bones: number;
  /** Length of the nose */
  nose: number;
  /** Width of its tip and wings */
  noseTip: number;
  /** A bump on the bridge */
  hook: number;
  /** Size of the eyes' opening */
  eye: number;
  /** Tilt of the eyes, outer corners up */
  tilt: number;
  /** Fullness of the lips */
  lips: number;
  /** Width of the mouth */
  mouth: number;
  /** Thickness of the brows */
  brow: number;
  /** Arch of the brows */
  arch: number;
  /** Forehead slope: 0 upright, 1 sloping */
  forehead: number;
  /** Lashes: 0 a man's fine line, 1 a woman's fuller, winged one */
  lashes: number;
}

const FACES: Face[] = [
  // The average face
  {
    jaw: 1,
    chin: 1,
    cheek: 1,
    bones: 1,
    nose: 1,
    noseTip: 1,
    hook: 0,
    eye: 1,
    tilt: 0.3,
    lips: 1,
    mouth: 1,
    brow: 1,
    arch: 0.5,
    forehead: 0.3,
    lashes: 0,
  },
  // Square and strong: a broad jaw, a prominent chin, heavy level brows
  {
    jaw: 1.2,
    chin: 1.35,
    cheek: 0.9,
    bones: 1.25,
    nose: 1.1,
    noseTip: 1.08,
    hook: 0.5,
    eye: 0.9,
    tilt: 0.05,
    lips: 0.85,
    mouth: 1.05,
    brow: 1.35,
    arch: 0.15,
    forehead: 0.5,
    lashes: 0,
  },
  // A woman's fine face: a narrow, soft jaw, a small nose, full lips,
  // big eyes under fine arched brows
  {
    jaw: 0.8,
    chin: 0.78,
    cheek: 1.04,
    bones: 1.05,
    nose: 0.8,
    noseTip: 0.82,
    hook: 0,
    eye: 1.1,
    tilt: 0.6,
    lips: 1.35,
    mouth: 0.9,
    brow: 0.6,
    arch: 1,
    forehead: 0.1,
    lashes: 1,
  },
  // Broad: wide cheekbones and nose, full lips
  {
    jaw: 1.1,
    chin: 0.95,
    cheek: 1.06,
    bones: 1.3,
    nose: 0.95,
    noseTip: 1.4,
    hook: 0,
    eye: 0.96,
    tilt: 0.2,
    lips: 1.35,
    mouth: 1.1,
    brow: 1.15,
    arch: 0.35,
    forehead: 0.35,
    lashes: 0,
  },
  // Long and lean: a long nose with a bump, hollow cheeks, a pointed chin
  {
    jaw: 0.92,
    chin: 1.2,
    cheek: 0.8,
    bones: 1.15,
    nose: 1.25,
    noseTip: 0.88,
    hook: 1,
    eye: 0.92,
    tilt: 0.1,
    lips: 0.85,
    mouth: 0.96,
    brow: 1.05,
    arch: 0.6,
    forehead: 0.6,
    lashes: 0,
  },
  // A woman's round, young face: soft cheeks, a short nose, open eyes
  {
    jaw: 0.85,
    chin: 0.84,
    cheek: 1.14,
    bones: 0.95,
    nose: 0.78,
    noseTip: 0.95,
    hook: 0,
    eye: 1.06,
    tilt: 0.45,
    lips: 1.3,
    mouth: 0.94,
    brow: 0.68,
    arch: 0.75,
    forehead: 0.15,
    lashes: 1,
  },
];

export const FACE_COUNT = FACES.length;

export const faceOf = (index: number) =>
  FACES[((index % FACES.length) + FACES.length) % FACES.length];

/** The nose's tip, forward, and its base, its height, m, for a 0.265 m head */
export const noseOf = (f: Face) => ({
  tip: 0.1255 + 0.008 * (f.nose - 1),
  base: 0.0405 - 0.012 * (f.nose - 1),
});

/** Half the mouth's width, m, for a 0.265 m head */
export const MOUTH_HALF = 0.0245;
/** Height of the mouth's line over the neck's top, m */
export const MOUTH_Y = 0.0205;
/** How much the mouth's corners rise over its middle, m */
export const MOUTH_LIFT = 0.0012;

/** The eyeball's radius, m, for a 0.265 m head */
const EYEBALL = 0.0158;

/** Where the eyes are, and how big, for a face */
export function eyes(index: number, k: number) {
  const f = faceOf(index);
  const r = EYEBALL * k * (0.94 + 0.06 * f.eye);
  return {
    radius: r,
    centres: [1, -1].map(
      (side) => new THREE.Vector3(0.0835 * k, 0.088 * k, side * 0.035 * k),
    ) as [THREE.Vector3, THREE.Vector3],
  };
}

/** The cranium: hair and helmets are shaped round it */
export const cranium = (k: number): { c: Vec3; r: Vec3 } => ({
  c: [-0.004 * k, 0.11 * k, 0],
  r: [0.106 * k, 0.099 * k, 0.083 * k],
});

/**
 * Where hair grows, round the head: for each angle seen from above, from
 * straight ahead (0) round to the nape (π), the hairline's height and the
 * height a faded cut's full length starts at (k = 1). The hairline runs
 * straight across the forehead, turns down at the temples' corners into
 * the sideburns, arches over the ears and drops to the nape; a fade keeps
 * the sides and back short below the second line, longer above it.
 */
const HAIRLINE: [number, number, number][] = [
  [0, 0.151, 0.151],
  [0.45, 0.149, 0.149],
  [0.62, 0.145, 0.145],
  [0.82, 0.128, 0.136],
  [1.05, 0.104, 0.134],
  [1.17, 0.078, 0.136],
  [1.33, 0.078, 0.134],
  [1.41, 0.108, 0.134],
  [1.55, 0.114, 0.134],
  [1.9, 0.112, 0.134],
  [2.05, 0.09, 0.132],
  [2.4, 0.055, 0.124],
  [Math.PI, 0.042, 0.114],
];

/** The hairline and the fade's top at a point (see HAIRLINE), k = 1 */
export function hairlineAt(x: number, z: number): [number, number] {
  const a = Math.atan2(Math.abs(z), x + 0.004);
  let [line, top] = [HAIRLINE[0][1], HAIRLINE[0][2]];
  for (let i = 1; i < HAIRLINE.length; i += 1) {
    const [a0] = HAIRLINE[i - 1];
    const [a1, l1, t1] = HAIRLINE[i];
    const t = Math.min(1, Math.max(0, (a - a0) / (a1 - a0)));
    line += (l1 - line) * t;
    top += (t1 - top) * t;
  }
  return [line, top];
}

/** The same in GLSL, for the scalp's paint: `riderHairline(p)` */
export const HAIRLINE_GLSL = `
vec2 riderHairline(vec3 p) {
  float a = atan(abs(p.z), p.x + 0.004);
  vec2 h = vec2(${HAIRLINE[0][1].toFixed(4)}, ${HAIRLINE[0][2].toFixed(4)});
${HAIRLINE.slice(1)
  .map(
    ([a1, l1, t1], i) =>
      `  h = mix(h, vec2(${l1.toFixed(4)}, ${t1.toFixed(4)}), clamp((a - ${HAIRLINE[i][0].toFixed(4)}) / ${(a1 - HAIRLINE[i][0]).toFixed(4)}, 0.0, 1.0));`,
  )
  .join('\n')}
  return h;
}
`;

/** The forehead's front, flat between the temples, grown by `grow` m */
const forehead = (k: number, grow: number) =>
  ellipsoid(
    [0.062 * k, 0.128 * k, 0],
    [(0.04 + grow) * k, (0.05 + grow) * k, (0.07 + grow) * k],
  );

/**
 * The scalp hair grows from, k = 1: the cranium and the forehead's front.
 * Signed distance, m
 */
export function scalpDistance(): (x: number, y: number, z: number) => number {
  const head = cranium(1);
  const skull = ellipsoid(head.c, head.r);
  const brow = forehead(1, 0);
  return (x, y, z) =>
    smin(skull.distance(x, y, z), brow.distance(x, y, z), 0.03);
}

export const scaled = (v: Vec3, k: number): Vec3 => [
  v[0] * k,
  v[1] * k,
  v[2] * k,
];

/**
 * An eye's opening, the almond the lids leave: for t from -1 (inner
 * corner) to 1 (outer), the upper and lower edges' heights over the eye's
 * centre, m (k = 1). The upper lid peaks a little inwards of the middle,
 * the lower a little outwards, as real lids do.
 */
export function eyeOpening(f: Face) {
  const half = 0.0168 * (0.95 + 0.05 * f.eye);
  const up = 0.0074 * f.eye;
  const down = 0.0058 * f.eye;
  const tilt = 0.0016 * f.tilt;
  return {
    half,
    upper: (t: number) =>
      up * Math.pow(Math.max(0, 1 - t * t), 0.7) * (1 - 0.18 * t) + tilt * t,
    lower: (t: number) =>
      -down * Math.pow(Math.max(0, 1 - t * t), 1.1) * (1 + 0.1 * t) + tilt * t,
  };
}

export function sculptHead(
  index: number,
  k: number,
  neckBase: Vec3,
  girth: number,
  withEars = true,
): Sculpture {
  const f = faceOf(index);
  const steps: Step[] = [];
  const add = (shape: Primitive, k0: number, tag: number = HEAD_REGION.skin) =>
    steps.push({ shape, k: k0 * k, tag });
  const carve = (
    shape: Primitive,
    k0: number,
    tag: number = HEAD_REGION.skin,
  ) => steps.push({ shape, k: k0 * k, tag, carve: true });
  const P = (x: number, y: number, z: number): Vec3 => [x * k, y * k, z * k];
  const S = (x: number, y: number, z: number): Vec3 => [x * k, y * k, z * k];

  // The cranium, its forehead a little sloped for some faces
  const head = cranium(k);
  add(ellipsoid(head.c, head.r, basisEuler(0, 0, f.forehead * 0.1)), 0);
  // The forehead's front plane, flat between the temples
  add(forehead(k, 0), 0.03);
  // The face's mass, from the brow to the upper lip: no muzzle, its
  // front a gentle curve
  add(ellipsoid(P(0.05, 0.064, 0), S(0.058, 0.062, 0.054 * f.cheek)), 0.026);
  // The muzzle: the dental arch under the lips, rounding the mouth forward
  add(ellipsoid(P(0.083, 0.026, 0), S(0.019, 0.02, 0.026)), 0.02);
  // The chin: forward and down, its point a little flat
  const chinX = 0.1 + 0.005 * (f.chin - 1);
  const chinY = -0.004 - 0.014 * (f.chin - 1);
  // The lower face's mass behind the mouth, filling out to the jaw's two
  // sides, so nothing sinks between the chin and the cheeks
  add(ellipsoid(P(0.06, 0.018, 0), S(0.048, 0.032, 0.042 * f.jaw)), 0.03);
  // The jaw: each side of the mandible one straight bar from its angle
  // under the ear to the chin, both meeting there: a single line from ear
  // to ear, with no chin standing out of it nor a notch on either side
  const chinHalf = 0.016 * (0.6 + 0.4 * f.jaw);
  for (const z of [1, -1])
    add(
      roundCone(
        P(0.002, 0.02, z * 0.048 * f.jaw),
        P(chinX - 0.012, chinY + 0.002, z * chinHalf),
        0.015 * k,
        0.0135 * k,
      ),
      0.03 + 0.02 * Math.max(0, 1 - f.jaw),
    );
  // The chin's front, a little flat across, at the bars' meeting
  add(
    capsule(
      P(chinX - 0.012, chinY + 0.002, -chinHalf),
      P(chinX - 0.012, chinY + 0.002, chinHalf),
      0.0135 * k,
    ),
    0.024,
  );
  // The jaw's angles under each ear
  for (const z of [1, -1])
    add(
      ellipsoid(P(0.002, 0.014, z * 0.048 * f.jaw), S(0.022, 0.022, 0.012)),
      0.022,
    );
  // The face's sides, from the cheekbones down to the jaw's angles: one
  // flat plane over the masseter, so the jaw line runs straight from the
  // ear to the chin instead of pinching in under the cheekbones
  for (const z of [1, -1])
    add(
      ellipsoid(
        P(0.04, 0.034 + 0.01 * (1 - f.jaw), z * 0.048 * (0.55 + 0.45 * f.jaw)),
        S(0.034, 0.032, 0.016),
        basisEuler(0, z * 0.3, 0),
      ),
      0.05,
    );
  // Cheekbones, high under the outer corners of the eyes, running back
  // to the ear as the zygomatic arch: a ridge, never a knob
  for (const z of [1, -1])
    add(
      capsule(
        P(0.07, 0.064, z * 0.049),
        P(0.018, 0.068, z * (0.064 + 0.004 * (f.bones - 1))),
        (0.0075 + 0.0015 * (f.bones - 1)) * k,
      ),
      0.03,
    );
  // The cheeks' flesh under them, down to the jaw: a full face, not a
  // gaunt one, fuller on round faces
  for (const z of [1, -1])
    add(
      ellipsoid(
        P(0.062, 0.042, z * 0.039),
        S(0.024, 0.022, 0.012 * f.cheek),
        basisEuler(0, z * 0.45, 0),
      ),
      0.03,
    );
  // The brow ridge, over both eyes, and the glabella between
  add(
    capsule(P(0.0895, 0.104, -0.034), P(0.0895, 0.104, 0.034), 0.0125 * k),
    0.016,
  );
  add(sphere(P(0.094, 0.101, 0), 0.01 * k), 0.016);

  // The eyes: a full lid over each, its opening carved as an almond; the
  // crisp edges are the lids' own meshes (see `eyeParts`)
  const eye = eyes(index, k);
  const open = eyeOpening(f);
  for (const c of eye.centres) {
    const outward = Math.sign(c.z);
    // The socket: the face's mass hollowed back to the eyeball, so the
    // lids lie on it rather than in front of it and the eye is not seen
    // down a tunnel
    carve(
      ellipsoid(
        [c.x + 0.008 * k, c.y + 0.0015 * k, c.z],
        [
          eye.radius + 0.006 * k,
          eye.radius + 0.0035 * k,
          eye.radius + 0.005 * k,
        ],
      ),
      0.016,
    );
    // The lids' mass, a thin shell round over the eyeball
    add(
      ellipsoid(
        [c.x + 0.001 * k, c.y + 0.0008 * k, c.z],
        [
          eye.radius + 0.0022 * k,
          eye.radius + 0.0022 * k,
          eye.radius + 0.0035 * k,
        ],
      ),
      0.016,
    );
    // The opening: from in front of the face back past the eyeball's
    // middle, a little inside the almond, so the skin closes on the lids'
    // rims (see `faceParts`) and no gap shows between them
    const mid = (open.upper(0) + open.lower(0)) / 2;
    carve(
      ellipsoid(
        [c.x + 0.014 * k, c.y + mid * k, c.z + outward * 0.0004 * k],
        [
          0.024 * k,
          ((open.upper(0) - open.lower(0)) / 2 - 0.0011) * k,
          (open.half - 0.0024) * k,
        ],
        basisEuler(outward * open.upper(1) * 9, 0, 0),
      ),
      0.003,
    );
    // The outer corner, where the lids meet against the eyeball's side:
    // without it the opening's point looked into the dark behind the eye
    const corner = eyeOpening(f).upper(1);
    add(
      ellipsoid(
        [
          c.x + 0.0045 * k,
          c.y + corner * k,
          c.z + outward * (open.half + 0.0002) * k,
        ],
        [0.0042 * k, 0.0026 * k, 0.0032 * k],
      ),
      0.0025,
    );
  }

  // The nose: a straight bridge from the brow down to a soft tip, the
  // wings either side swelling out of the cheeks, the underside sloping
  // back to the lip. Blended broadly, so no dent shows at these cells;
  // the nostrils and the wings' creases are painted (see headMaterial)
  const { tip, base } = noseOf(f);
  add(
    roundCone(
      P(0.1015, 0.094, 0),
      P(tip - 0.002, base + 0.013, 0),
      0.0045 * k,
      0.0056 * k * f.noseTip,
    ),
    0.013,
  );
  // The nose's sides, from the bridge down to the wings: filled out, so
  // the tip, the wings and the bridge read as one nose rather than a
  // ball with two more beside it and a hollow over each nostril
  add(
    ellipsoid(
      P(tip - 0.011, base + 0.012, 0),
      S(0.0105, 0.0125, 0.0092 * (0.6 + 0.4 * f.noseTip)),
    ),
    0.009,
  );
  if (f.hook > 0)
    add(sphere(P(0.112, 0.074, 0), 0.0062 * k * (0.9 + 0.1 * f.hook)), 0.006);
  add(
    ellipsoid(
      P(tip - 0.002, base + 0.0088, 0),
      S(0.0078, 0.0068, 0.0078 * f.noseTip),
    ),
    0.005,
  );
  // The underside, from the tip back to the lip: the columella between
  // the nostrils
  add(
    ellipsoid(
      P(tip - 0.0085, base + 0.0042, 0),
      S(0.0085, 0.0034, 0.0045 * f.noseTip),
      basisEuler(0, 0, -0.25),
    ),
    0.005,
  );
  for (const z of [1, -1])
    add(
      ellipsoid(
        P(tip - 0.0135, base + 0.0056, z * 0.0122 * f.noseTip),
        S(0.0085, 0.0056, 0.0052),
        basisEuler(0, z * 0.3, 0),
      ),
      0.0075,
    );
  // The mouth: thin, clean lips, their line a gentle bow; corners tucked.
  // Their colour is painted by the shader, not tagged
  const mouthY = MOUTH_Y;
  const l = f.lips;
  const w = MOUTH_HALF * f.mouth;
  add(
    ellipsoid(
      P(0.1062, mouthY + 0.0034 * l, 0),
      S(0.0058, 0.004 * l, w),
      basisEuler(0, 0, 0.35),
    ),
    0.004,
  );
  add(
    ellipsoid(
      P(0.1028, mouthY - 0.0046 * l, 0),
      S(0.006, 0.0056 * l, w * 0.86),
      basisEuler(0, 0, -0.3),
    ),
    0.004,
  );
  // The line between them, rising a little to the corners: at rest, a
  // face that is pleasant rather than glum
  for (const z of [1, -1])
    carve(
      capsule(
        P(0.11, mouthY, 0),
        P(0.106, mouthY + MOUTH_LIFT, z * w * 0.95),
        0.0004 * k,
      ),
      0.0016,
    );
  // The fold under the lower lip, above the chin
  carve(
    capsule(
      P(0.098, mouthY - 0.0125, -0.008),
      P(0.098, mouthY - 0.0125, 0.008),
      0.0022 * k,
    ),
    0.006,
  );

  // Ears: too fine for this field's cells, they are meshes of their own
  // (see `earGeometry`). The field keeps a low mound where each is rooted,
  // so the skin swells into it; and, for fitting straps and glasses arms
  // (`withEars`), the ear's whole volume
  for (const z of [1, -1]) {
    const at = EAR_AT;
    add(
      ellipsoid(
        P(at[0] + 0.006, at[1] - 0.004, z * (at[2] - 0.006)),
        S(0.01, 0.017, 0.005),
      ),
      0.01,
    );
    if (withEars) add(earShape(z as 1 | -1, k), 0.002 * k);
  }

  // The neck, down into the torso
  add(
    roundCone(
      P(-0.022, 0.03, 0),
      neckBase,
      0.058 * k * girth * (1 - 0.14 * f.lashes),
      0.064 * k * girth * (1 - 0.12 * f.lashes),
    ),
    0.016,
  );
  return new Sculpture(steps);
}

/** Where each ear is rooted (left; the right mirrored), k = 1 */
const EAR_AT: Vec3 = [-0.014, 0.072, 0.079];
/** The line it hinges out from, its front edge, in its own frame */
const EAR_HINGE = 0.011;
/** The ear's back edge standing off the skull, rad */
const EAR_FLARE = 0.34;
/** Its long axis leaning back from upright, rad */
const EAR_TILT = 0.2;

/**
 * A tube through points `[x, y, z, r]`: round cones end to end, joined
 * sharply among themselves (a smooth join would bead at every point) and
 * blended as one into whatever it is added to
 */
function tube(through: [number, number, number, number][]): Primitive {
  // Catmull-Rom through the points, radius and all: a polyline's corners
  // would show as folds along the rim
  const points: number[][] = [];
  const n = through.length;
  const at = (i: number) => through[Math.min(n - 1, Math.max(0, i))];
  for (let i = 0; i + 1 < n; i += 1)
    for (let step = 0; step < 6; step += 1) {
      const t = step / 6;
      const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      points.push(
        p1.map(
          (_, j) =>
            0.5 *
            (2 * p1[j] +
              (p2[j] - p0[j]) * t +
              (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t +
              (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t * t * t),
        ),
      );
    }
  points.push(through[n - 1]);
  const cones: Primitive[] = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const [ax, ay, az, ar] = points[i];
    const [bx, by, bz, br] = points[i + 1];
    cones.push(roundCone([ax, ay, az], [bx, by, bz], ar, br));
  }
  const centre: Vec3 = [0, 0, 0];
  for (const c of cones)
    for (let j = 0; j < 3; j += 1) centre[j] += c.centre[j] / cones.length;
  let radius = 0;
  for (const c of cones)
    radius = Math.max(
      radius,
      Math.hypot(
        c.centre[0] - centre[0],
        c.centre[1] - centre[1],
        c.centre[2] - centre[2],
      ) + c.radius,
    );
  return {
    centre,
    radius,
    distance: (x, y, z) => {
      let d = Infinity;
      for (const c of cones) d = Math.min(d, c.distance(x, y, z));
      return d;
    },
  };
}

/**
 * A left ear in its own frame (x forward, y up, z out from the head;
 * k = 1), as the ear is built: a thin sheet of cartilage whose rim, the
 * helix, rolls over from inside the bowl round the top and down the back
 * to the lobe; inside it the antihelix, a ridge forking in two under the
 * top; the concha, the deep bowl round the canal, with the tragus in
 * front of it and the antitragus below; the soft lobe at the bottom.
 */
function sculptEar() {
  const steps: Step[] = [];
  const add = (shape: Primitive, k: number, tag: number = HEAD_REGION.skin) =>
    steps.push({ shape, k, tag });
  const carve = (shape: Primitive, k: number, tag: number) =>
    steps.push({ shape, k, tag, carve: true });
  // The sheet, and the root behind the bowl that joins it to the head
  add(ellipsoid([-0.0055, 0.005, 0.0024], [0.011, 0.0195, 0.0026]), 0);
  add(ellipsoid([0.002, -0.003, -0.004], [0.0115, 0.0145, 0.0085]), 0.004);
  // The helix: from inside the bowl, up the front, over the top, down the
  // back, thinning into the lobe
  add(
    tube([
      [0.0012, 0.0012, 0.0022, 0.0015],
      [0.0062, 0.0085, 0.0045, 0.0023],
      [0.0076, 0.0175, 0.005, 0.0027],
      [0.0038, 0.0255, 0.0049, 0.003],
      [-0.0042, 0.0292, 0.005, 0.003],
      [-0.0118, 0.0258, 0.005, 0.003],
      [-0.0163, 0.0168, 0.0049, 0.0029],
      [-0.0176, 0.0055, 0.0048, 0.0028],
      [-0.0166, -0.0058, 0.0046, 0.0027],
      [-0.0138, -0.0148, 0.0043, 0.0027],
    ]),
    0.002,
  );
  // The lobe: soft, thicker than the cartilage, its back rounded
  add(ellipsoid([-0.0072, -0.0215, 0.0028], [0.0076, 0.0088, 0.0036]), 0.004);
  // The antihelix, rising from the antitragus and forking under the top
  const stem: [number, number, number, number][] = [
    [-0.0058, -0.0108, 0.0052, 0.0021],
    [-0.0098, -0.0018, 0.0057, 0.0024],
    [-0.0094, 0.0078, 0.0057, 0.0023],
  ];
  add(tube(stem), 0.0024);
  add(
    tube([
      stem[2],
      [-0.0068, 0.0162, 0.0054, 0.0019],
      [-0.0024, 0.0208, 0.0046, 0.0019],
    ]),
    0.0022,
  );
  add(
    tube([
      stem[2],
      [-0.0032, 0.0118, 0.0052, 0.0018],
      [0.0026, 0.0128, 0.0042, 0.0016],
    ]),
    0.0022,
  );
  // The tragus over the canal, the antitragus across from it
  add(ellipsoid([0.0104, -0.0042, 0.0042], [0.0028, 0.0046, 0.0029]), 0.003);
  add(sphere([-0.0044, -0.0118, 0.0052], 0.0027), 0.0018);
  // The concha: the bowl between them, in shade: the canal itself hides behind the tragus
  carve(
    ellipsoid([0.0012, -0.0022, 0.0064], [0.0074, 0.0088, 0.0062]),
    0.0022,
    HEAD_REGION.earInner,
  );
  // Cut flat inside the head, where nothing shows
  return new Sculpture([
    ...steps,
    { shape: halfSpace([0, 0, -0.0075], [0, 0, 1]), k: 0, tag: 0, carve: true },
  ]);
}

/**
 * The left ear's frame in the head's (k = 1): swung out from its front
 * edge, so the back stands off the skull and the front stays rooted by
 * the cheek, and leaning back
 */
const EAR_PLACE = new THREE.Matrix4()
  .makeTranslation(EAR_AT[0] + EAR_HINGE, EAR_AT[1], EAR_AT[2])
  .multiply(new THREE.Matrix4().makeRotationY(EAR_FLARE))
  .multiply(new THREE.Matrix4().makeTranslation(-EAR_HINGE, 0, 0))
  .multiply(new THREE.Matrix4().makeRotationZ(EAR_TILT));
const EAR_LOCAL = EAR_PLACE.clone().invert();

let earSculpture: Sculpture | null = null;
let earCache: THREE.BufferGeometry | null = null;
const ear = () => (earSculpture ??= sculptEar());

/**
 * An ear as a shape in the head's frame, for a head of scale k: what the
 * straps and the glasses' arms are kept clear of
 */
function earShape(side: 1 | -1, k: number): Primitive {
  const q = new THREE.Vector3();
  return {
    centre: [EAR_AT[0] * k, EAR_AT[1] * k, side * EAR_AT[2] * k],
    radius: 0.045 * k,
    distance: (x, y, z) => {
      q.set(x / k, y / k, (side * z) / k).applyMatrix4(EAR_LOCAL);
      return ear().distance(q.x, q.y, q.z) * k;
    },
  };
}

/** Both ears, in the head's frame, for a head of scale k */
export function earGeometry(k: number) {
  if (!earCache) {
    earCache = meshTagged(
      ear(),
      [-0.024, -0.034, -0.009],
      [0.015, 0.036, 0.011],
      // Fine enough for the rims, coarse enough to stay a few thousand
      // triangles
      0.00125,
    );
    // Every vertex marked as the ear's, for the shader
    const region = earCache.getAttribute('region');
    for (let v = 0; v < region.count; v += 1) region.setX(v, 1);
  }
  const place = (side: 1 | -1) => {
    const g = earCache!.clone();
    g.applyMatrix4(EAR_PLACE);
    g.scale(k, k, k * side);
    if (side < 0) {
      // Mirrored: its faces turned back out
      const array = g.getIndex()!.array;
      for (let i = 0; i < array.length; i += 3) {
        const t = array[i + 1];
        array[i + 1] = array[i + 2];
        array[i + 2] = t;
      }
    }
    return g;
  };
  return [place(1), place(-1)];
}

/**
 * A tube along points, its radius varying along it and its section an
 * ellipse (`flat` < 1 flattens it against `up`): lids, lashes, brows.
 * Tagged with one region for the head's shader.
 */
function ribbon(
  points: THREE.Vector3[],
  radius: (t: number) => number,
  up: (t: number) => THREE.Vector3,
  region: [number, number, number, number],
  flat = 1,
  sides = 10,
) {
  const n = points.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const regions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const t = i / (n - 1);
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(n - 1, i + 1)];
    const tangent = b.clone().sub(a).normalize();
    const u = up(t)
      .clone()
      .sub(tangent.clone().multiplyScalar(up(t).dot(tangent)))
      .normalize();
    const v = tangent.clone().cross(u).normalize();
    const r = radius(t);
    for (let j = 0; j < sides; j += 1) {
      const angle = (j / sides) * Math.PI * 2;
      const nu = Math.cos(angle) * flat;
      const nv = Math.sin(angle);
      const normal = u
        .clone()
        .multiplyScalar(Math.cos(angle) / Math.max(flat, 0.05))
        .addScaledVector(v, nv)
        .normalize();
      const pos = points[i]
        .clone()
        .addScaledVector(u, nu * r)
        .addScaledVector(v, nv * r);
      positions.push(pos.x, pos.y, pos.z);
      normals.push(normal.x, normal.y, normal.z);
      regions.push(...region);
    }
  }
  for (let i = 0; i + 1 < n; i += 1)
    for (let j = 0; j < sides; j += 1) {
      const a = i * sides + j;
      const b = i * sides + ((j + 1) % sides);
      // Wound so the outside faces out
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('region', new THREE.Float32BufferAttribute(regions, 4));
  g.setIndex(indices);
  return g;
}

/** The ears' inner colour, nearly: the lower lid's rim in shade */
const LOWER_LID_REGION: [number, number, number, number] = [0, 0, 0.8, 0];
/** Lashes and the lash line: the shader's darkest */
const LASH_REGION: [number, number, number, number] = [0, 0, 0, 1];

/**
 * The parts too fine for the field: each eye's lids rolled along the
 * opening's edges, the lash line along the upper one, the caruncles.
 * Built as tubes, so their edges stay crisp.
 */
export function faceParts(index: number, k: number) {
  const f = faceOf(index);
  const eye = eyes(index, k);
  const open = eyeOpening(f);
  const parts: THREE.BufferGeometry[] = [];
  const forward = new THREE.Vector3(1, 0, 0);
  for (const c of eye.centres) {
    const outward = Math.sign(c.z);
    const R = eye.radius + 0.0017 * k;
    // The lids lie on the eyeball, a little proud of it, and wider than it
    // across: the opening's corners wrap round its sides instead of
    // falling back to its middle, where they left a deep notch
    const Rz = Math.max(R, open.half * 1.04 * k);
    const onLid = (dy: number, dz: number, out = 0) => {
      const s = 1 - (dy / R) ** 2 - (dz / Rz) ** 2;
      const dx = R * Math.sqrt(Math.max(0, s));
      return new THREE.Vector3(c.x + dx + out, c.y + dy, c.z + dz);
    };
    const edge = (t: number, which: 'upper' | 'lower', out = 0) =>
      onLid(
        (which === 'upper' ? open.upper(t) : open.lower(t)) * k,
        outward * t * open.half * k,
        out,
      );
    const line = (
      which: 'upper' | 'lower',
      from: number,
      to: number,
      out = 0,
    ) =>
      Array.from({ length: 25 }, (_, i) =>
        edge(from + ((to - from) * i) / 24, which, out),
      );
    // The upper lid's rim, where the lashes grow: a dark line the width of
    // the lashes' roots, thickest towards the outer corner. Seen from in
    // front, this is what draws the eye
    parts.push(
      ribbon(
        line('upper', -0.9, 0.9, 0.0008 * k),
        (t) =>
          (0.0009 +
            0.0003 * f.lashes +
            0.0005 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.85))) *
          // Tapering into the corners: blunt ends stood out past them,
          // and a thick one hooked down at the outer corner
          Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.6) *
          k,
        () => forward,
        LASH_REGION,
        0.9,
      ),
    );
    // The lower lid: a fine rim, its wet inner edge pinker
    parts.push(
      ribbon(
        line('lower', -0.88, 0.88, 0.0007 * k),
        (t) =>
          (0.0004 + 0.0003 * Math.sin(Math.PI * t)) *
          // Closing on the upper lid's at each corner
          Math.pow(Math.sin(Math.PI * t), 0.4) *
          k,
        () => forward,
        LOWER_LID_REGION,
        0.9,
      ),
    );
    // The caruncle, pink in the inner corner
    const caruncle = new THREE.SphereGeometry(0.0021 * k, 10, 8);
    caruncle.scale(0.8, 1.15, 1);
    const inner = edge(-1, 'upper').lerp(edge(-1, 'lower'), 0.5);
    caruncle.translate(
      inner.x + 0.0004 * k,
      inner.y - 0.0003 * k,
      inner.z + outward * 0.0012 * k,
    );
    const pink = new Float32Array(caruncle.getAttribute('position').count * 4);
    for (let i = 0; i < pink.length; i += 4) pink[i + 2] = 1;
    caruncle.setAttribute('region', new THREE.BufferAttribute(pink, 4));
    caruncle.deleteAttribute('uv');
    parts.push(caruncle);
    // The lashes themselves are painted on the lid (see headMaterial): a
    // ribbon of them standing out caught the light as a pale line
    // The brows are painted (see headMaterial): a tube's hard silhouette
    // read as a sticker, never as hair
  }
  return parts;
}

/** A sculpture's mesh, each vertex tagged with its region */
/**
 * Drops the pieces of a mesh smaller than `least` triangles: a heaped
 * surface (curls, tufts) leaves specks floating off it where a noise peak
 * closes on itself
 */
function dropSpecks(geometry: THREE.BufferGeometry, least: number) {
  const index = geometry.getIndex();
  if (!index) return geometry;
  const count = geometry.getAttribute('position').count;
  const parent = new Int32Array(count).map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const ids = index.array;
  for (let t = 0; t < ids.length; t += 3) {
    const a = find(ids[t]);
    parent[find(ids[t + 1])] = a;
    parent[find(ids[t + 2])] = a;
  }
  const size = new Map<number, number>();
  for (let t = 0; t < ids.length; t += 3) {
    const r = find(ids[t]);
    size.set(r, (size.get(r) ?? 0) + 1);
  }
  const kept: number[] = [];
  for (let t = 0; t < ids.length; t += 3)
    if ((size.get(find(ids[t])) ?? 0) >= least)
      kept.push(ids[t], ids[t + 1], ids[t + 2]);
  geometry.setIndex(kept);
  return geometry;
}

export function meshTagged(
  sculpture: Sculpture,
  min: Vec3,
  max: Vec3,
  cell: number,
  relax = 1,
  /** Pieces under this many triangles are dropped */
  least = 0,
) {
  const geometry = meshField(sculpture, { min, max, cell, relax });
  if (least > 0) dropSpecks(geometry, least);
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
  const sculpture = sculptHead(index, k, neckBase, girth, false);
  const skin = meshTagged(
    sculpture,
    [
      Math.min(-0.14 * k, neckBase[0] - 0.08 * k),
      Math.min(-0.1 * k, neckBase[1] - 0.08 * k),
      -0.13 * k,
    ],
    [0.17 * k, 0.23 * k, 0.13 * k],
    // Fine enough for the jaw's and the cheekbones' crisp planes; the
    // details finer still (lids, brows, ears) are meshes of their own
    0.0031 * k,
  );
  // Round each eye and over the nose, the skin meshed again three times
  // finer: the lids' edges, the eyes' corners, the nose's sides are too
  // small for the face's cells, which left them ragged. Each patch overlaps what is left of the
  // coarse skin by a few millimetres, lifted a hair over it there so the
  // two never flicker
  const { tip, base } = noseOf(faceOf(index));
  const boxes: [Vec3, Vec3][] = [
    ...eyes(index, k).centres.map((c): [Vec3, Vec3] => [
      [c.x - 0.006 * k, c.y - 0.017 * k, c.z - 0.027 * k],
      [c.x + 0.032 * k, c.y + 0.022 * k, c.z + 0.027 * k],
    ]),
    // And the nose, below the eyes' patches: narrow, it caught the light
    // facet by facet
    [
      [(tip - 0.034) * k, (base - 0.012) * k, -0.026 * k],
      [(tip + 0.008) * k, 0.07 * k, 0.026 * k],
    ],
  ];
  const patches = boxes.map(([min, max]) => {
    const fine = meshTagged(sculpture, min, max, 0.001 * k);
    const margin = 0.0012 * k;
    const overlap = 0.004 * k;
    keepTriangles(fine, (p) => inBox(p, min, max, margin));
    keepTriangles(skin, (p) => !inBox(p, min, max, margin + overlap));
    const position = fine.getAttribute('position');
    const normal = fine.getAttribute('normal');
    for (let v = 0; v < position.count; v += 1) {
      const p = new THREE.Vector3().fromBufferAttribute(position, v);
      const edge = Math.min(
        p.x - min[0],
        max[0] - p.x,
        p.y - min[1],
        max[1] - p.y,
        p.z - min[2],
        max[2] - p.z,
      );
      const lift = 0.00015 * k * (1 - smooth01((edge - margin) / overlap));
      position.setXYZ(
        v,
        p.x + normal.getX(v) * lift,
        p.y + normal.getY(v) * lift,
        p.z + normal.getZ(v) * lift,
      );
    }
    return fine;
  });
  return mergeGeometries([
    skin,
    ...patches,
    ...faceParts(index, k),
    ...earGeometry(k),
  ])!;
}

/** Whether a point is inside a box, at least `margin` from its sides */
const inBox = (p: THREE.Vector3, min: Vec3, max: Vec3, margin: number) =>
  p.x > min[0] + margin &&
  p.x < max[0] - margin &&
  p.y > min[1] + margin &&
  p.y < max[1] - margin &&
  p.z > min[2] + margin &&
  p.z < max[2] - margin;

/** Keeps only the triangles whose centre passes the test */
function keepTriangles(
  geometry: THREE.BufferGeometry,
  keep: (centre: THREE.Vector3) => boolean,
) {
  const index = geometry.getIndex();
  if (!index) return;
  const position = geometry.getAttribute('position');
  const kept: number[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const centre = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const [i0, i1, i2] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    centre.fromBufferAttribute(position, i0);
    a.fromBufferAttribute(position, i1);
    b.fromBufferAttribute(position, i2);
    centre.add(a).add(b).divideScalar(3);
    if (keep(centre)) kept.push(i0, i1, i2);
  }
  geometry.setIndex(kept);
}

/** An eyeball, its pupil looking along +x */
export function eyeGeometry(radius: number) {
  const g = new THREE.SphereGeometry(radius, 40, 28);
  g.rotateZ(-Math.PI / 2);
  // A little wider at its sides, well clear of the iris: the opening's
  // corners reach past a round eyeball's, which left a dark gap there
  const position = g.getAttribute('position');
  for (let v = 0; v < position.count; v += 1) {
    const z = position.getZ(v);
    const side = smooth01((Math.abs(z) / radius - 0.55) / 0.4);
    position.setZ(v, z * (1 + 0.16 * side));
  }
  // Its normals kept round: recomputed, they split along the UV seam
  return g;
}

// Hair --------------------------------------------------------------------

/**
 * A hair style, sculpted as hair is cut and combed: a thin layer over the
 * scalp above the hairline, then locks laid on it, each a tapering strand
 * of clumped hair following the skull from where it grows to where it
 * ends, a little lifted, blended only lightly into its neighbours so the
 * grooves between them stay. Curls are rings; a ponytail and a bun are
 * gathered locks. Cut back wherever a helmet sits.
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
  // Curls are tagged: the hair's shader draws their coils (region.x)
  const tag = style === 'curly' ? 1 : 0;
  const add = (shape: Primitive, k0: number) =>
    steps.push({ shape, k: k0 * k, tag });
  const P = (x: number, y: number, z: number): Vec3 => [x * k, y * k, z * k];
  let random = seed * 9301 + 49297;
  const rand = () => {
    random = (random * 9301 + 49297) % 233280;
    return random / 233280;
  };
  // A direction on the skull to the point that far out on it
  const on = (d: THREE.Vector3, lift: number): Vec3 => {
    const n = d.clone().normalize();
    return [
      head.c[0] + n.x * (head.r[0] + lift * k),
      head.c[1] + n.y * (head.r[1] + lift * k),
      head.c[2] + n.z * (head.r[2] + lift * k),
    ];
  };
  /**
   * A lock from direction `a` to `b` over the skull: segments along the
   * arc, thick where it grows, thin at its tip, lifted off the scalp and
   * then lying on it; `curl` bends its tip away from the skull
   */
  const lock = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    r0: number,
    r1: number,
    lift: number,
    curl = 0,
    blend = 0.004,
  ) => {
    const n = 5;
    let previous: Vec3 | null = null;
    let previousR = 0;
    for (let i = 0; i <= n; i += 1) {
      const t = i / n;
      const d = a.clone().lerp(b, t);
      const h = lift * (1 - 0.55 * t) + curl * t * t;
      const p = on(d, h);
      const r = (r0 + (r1 - r0) * t) * k;
      if (previous) add(roundCone(previous, p, previousR, r), blend);
      previous = p;
      previousR = r;
    }
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // Directions on the skull: the hairline round the face
  const hairline = (z: number) => V(0.9, 0.42 - 0.25 * z * z, z * 0.9);
  // The scalp the hair grows from: the cranium and the forehead's front
  const skull = ellipsoid(head.c, head.r);
  const brow = forehead(k, 0);
  const scalp = (x: number, y: number, z: number) =>
    smin(skull.distance(x, y, z), brow.distance(x, y, z), 0.03 * k);
  /**
   * Hair over the scalp from a line round the head (see HAIRLINE): for a
   * fade, its full length's line (below it the cropped hair is painted on
   * the skin), else the hairline itself. A `step` m thick at its edge, it
   * swells to `crown` m more over the top; `tufts` m heaps its surface in
   * clumps `scale` cm or so across, rounded with creases between them,
   * breaking its outline
   */
  const hairMass = (o: {
    crown: number;
    step: number;
    tufts: number;
    fine: number;
    scale?: number;
    /** Clumps drawn out along x (front to back), as combed hair's are */
    combed?: number;
    fade?: boolean;
  }): Primitive => ({
    centre: head.c,
    radius: Math.max(...head.r) + (o.crown + o.step + o.tufts + 0.03) * k,
    distance: (x, y, z) => {
      const [line, faded] = hairlineAt(x / k, z / k);
      const top = o.fade === false ? line : faded;
      const above = y / k - top;
      // Hidden under the skin below the line, its step at it
      const edge = smooth01((above + 0.008) / 0.02);
      const swell = smooth01(above / 0.075);
      const forward = 0.85 + 0.15 * Math.max(-1, Math.min(1, x / k / 0.06));
      // Below -6 mm (see the shell below) there is no hair at all
      const t = -0.008 + (o.step + 0.008) * edge + o.crown * swell * forward;
      const sc = o.scale ?? 1.9;
      const comb = o.combed ?? 1;
      // Combed hair's clumps are soft ridges; curls' rounded heaps with
      // creases between them
      const n = lumps(
        x / k / sc / comb,
        y / k / sc,
        (z / k / sc) * Math.sqrt(comb),
      );
      const a = comb > 1 ? n : 2 * Math.abs(n) - 1;
      const b =
        2 * Math.abs(lumps(x / k / 0.8 + 3.1, y / k / 0.8, z / k / 0.8)) - 1;
      const heap = o.tufts * (0.35 + 0.65 * swell) * a + o.fine * b;
      // Nothing well below the line: the forehead's shape there runs
      // through the eye sockets
      // A shell over the scalp, hollow inside: a solid would mesh a
      // hidden copy of the head inside it
      const d = scalp(x, y, z);
      return Math.max(
        d - (t + heap * edge) * k,
        -d - 0.006 * k,
        (top - 0.014) * k - y,
      );
    },
  });
  // Over the ears the hairline rises, and the sideburns come down in front
  const ears = (z: number) =>
    ellipsoid(P(-0.015, 0.073, z * 0.085), scaled([0.028, 0.039, 0.03], k));
  if (style === 'curly') {
    // Tight curls, faded at the sides and the back, a springy heap on top
    // whose clumps break its outline. The coils within the clumps are the
    // shader's (see hairMaterial)
    add(hairMass({ crown: 0.022, step: 0.01, tufts: 0.009, fine: 0.003 }), 0);
  } else if (style === 'short') {
    // A textured crop: faded sides, a couple of centimetres on top in
    // soft chunks, swept up at the front
    add(
      hairMass({
        crown: 0.014,
        step: 0.005,
        tufts: 0.0035,
        fine: 0.0008,
        scale: 1.5,
        combed: 3,
      }),
      0,
    );
  } else if (style === 'messy') {
    // Longer on top, tousled: bigger chunks every which way
    add(
      hairMass({
        crown: 0.02,
        step: 0.007,
        tufts: 0.0055,
        fine: 0.001,
        scale: 1.3,
        combed: 2.6,
      }),
      0,
    );
  } else {
    // Long hair: a layer over the whole scalp down to the hairline, under
    // the locks, so no scalp shows between them
    add(
      hairMass({
        crown: 0.004,
        step: 0.004,
        tufts: 0.0015,
        fine: 0.0006,
        fade: false,
      }),
      0,
    );
  }
  steps.push({ shape: ears(1), k: 0.01 * k, tag: 0, carve: true });
  steps.push({ shape: ears(-1), k: 0.01 * k, tag: 0, carve: true });

  // Under a helmet, ponytails and buns are tied low, below its rim
  const covered = helmet !== 'none';
  // Pulled back: every lock from the hairline over the skull to the tie
  const pulledBack = (tie: THREE.Vector3) => {
    // Under a helmet, only what shows below its rim at the back: the hair
    // gathered from behind the ears down to the low tie
    if (covered) {
      for (let i = 0; i < 14; i += 1) {
        const a = Math.PI * (0.72 + (0.56 * i) / 13);
        const start = V(Math.cos(a) * 0.8, 0.15, Math.sin(a) * 0.9);
        lock(start, tie, 0.011, 0.009, 0.007, 0, 0.006);
      }
      return;
    }
    // Many fine locks rather than a few thick ones: they read as hair
    // drawn back, not as rolls of clay
    for (let i = 0; i < 40; i += 1) {
      const z = -1 + (2 * i) / 39;
      const start = hairline(z).add(V(-0.08, 0, 0));
      lock(
        start,
        tie.clone().add(V(0, 0, z * 0.12)),
        0.0075,
        0.0055,
        0.005,
        0,
        0.003,
      );
    }
    for (let i = 0; i < 22; i += 1) {
      // Over the ears and the nape, up to the tie
      const a = Math.PI * (0.55 + (0.9 * i) / 21);
      const start = V(Math.cos(a) * 0.7, 0.05, Math.sin(a) * 1.1);
      lock(start, tie, 0.0075, 0.0055, 0.0045, 0, 0.003);
    }
  };

  if (style === 'ponytail') {
    const tie = covered ? V(-0.8, -0.9, 0) : V(-1, 0.12, 0);
    pulledBack(tie);
    // The band round the tie, then the tail: thick locks gathered there,
    // falling and swinging out a little behind the neck
    const root = on(tie, 0.012);
    add(sphere(root, 0.019 * k), 0.004);
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * Math.PI * 2;
      const dz = Math.cos(a) * 0.009;
      const dx = Math.sin(a) * 0.006;
      const start: Vec3 = [
        root[0] - 0.01 * k + dx * k,
        root[1],
        root[2] + dz * k,
      ];
      const mid: Vec3 = [
        root[0] - (0.04 + rand() * 0.008) * k,
        root[1] - 0.06 * k,
        root[2] + dz * 1.3 * k,
      ];
      const tip: Vec3 = [
        root[0] - (0.035 + rand() * 0.02) * k,
        root[1] - (0.15 + rand() * 0.03) * k,
        root[2] + dz * 0.6 * k,
      ];
      add(roundCone(start, mid, 0.011 * k, 0.01 * k), 0.006);
      add(roundCone(mid, tip, 0.01 * k, 0.003 * k), 0.006);
    }
  }

  if (style === 'bun') {
    const tie = covered ? V(-0.8, -0.85, 0) : V(-0.9, 0.42, 0);
    pulledBack(tie);
    // The bun: a coil of hair wound round itself, a fist's size
    const c = on(tie, 0.036);
    add(sphere(c, 0.026 * k), 0.006);
    for (let i = 0; i < 4; i += 1)
      add(
        torus(
          c,
          (0.024 - i * 0.005) * k,
          (0.009 - i * 0.0012) * k,
          basisEuler(0.35 * i, 0.5 * i, 1.3 + i * 0.4),
        ),
        0.004,
      );
  }

  if (style === 'long') {
    // Parted on one side, falling past the ears to below the shoulders,
    // tucked behind them, locks framing the face
    const part = V(0.3, 1, 0.25);
    for (let i = 0; i < 30; i += 1) {
      const side = i % 2 ? 1 : -1;
      // Swept back from the forehead over the temples, never hanging over
      // the brows
      const a = Math.PI * (0.34 + (0.66 * Math.floor(i / 2)) / 14);
      const end = V(
        Math.cos(a) * 0.9 - 0.1,
        0.32 * Math.max(0, Math.cos(a)),
        side * Math.sin(a) * 1.05,
      );
      lock(part, end, 0.013, 0.011, 0.01, 0, 0.005);
      // Then down from there, hanging and waving
      const top = on(end, 0.008);
      const bottom: Vec3 = [
        top[0] - (0.03 + rand() * 0.02) * k,
        top[1] - (0.16 + rand() * 0.04) * k,
        top[2] + side * (0.004 + rand() * 0.01) * k,
      ];
      const mid: Vec3 = [
        (top[0] + bottom[0]) / 2 - 0.006 * k,
        (top[1] + bottom[1]) / 2,
        (top[2] + bottom[2]) / 2 + side * 0.008 * k,
      ];
      if (top[0] > 0.02 * k) continue;
      add(roundCone(top, mid, 0.012 * k, 0.01 * k), 0.006);
      add(roundCone(mid, bottom, 0.01 * k, 0.003 * k), 0.006);
    }
  }

  const helmetShape = helmetVolume(helmet, k);
  if (helmetShape)
    steps.push({ shape: helmetShape, k: 0.003 * k, tag: 0, carve: true });
  return new Sculpture(steps);
}

/** 0 below 0, 1 above 1, eased between */
const smooth01 = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Smooth lumps about a centimetre across, -1 to 1: tufts of beard */
function lumps(x: number, y: number, z: number) {
  const f = 110;
  const hash = (i: number, j: number, l: number) => {
    const h = Math.sin(i * 127.1 + j * 311.7 + l * 74.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const [px, py, pz] = [x * f, y * f, z * f];
  const [i, j, l] = [Math.floor(px), Math.floor(py), Math.floor(pz)];
  const s = (t: number) => t * t * (3 - 2 * t);
  const [u, v, w] = [s(px - i), s(py - j), s(pz - l)];
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (a: number, b: number, d: number) => hash(i + a, j + b, l + d);
  return (
    lerp(
      lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
      lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v),
      w,
    ) *
      2 -
    1
  );
}

/**
 * Moustache or beard, the hair's colour, grown on the face itself: the
 * skin's own surface lifted by the hair's thickness, kept to where a beard
 * grows (the jaw, the chin, the upper lip, up the cheeks to a line from
 * the sideburns), the lips left clear. It follows the face it grows on.
 */
export function sculptFacialHair(
  kind: FacialHair,
  index: number,
  k: number,
): Sculpture | null {
  if (kind === 'none' || kind === 'stubble') return null;
  const f = faceOf(index);
  // The face alone, its neck no matter
  const face = sculptHead(index, k, [-0.03 * k, -0.09 * k, 0], 1, false);
  const P = (x: number, y: number, z: number): Vec3 => [x * k, y * k, z * k];
  const mouthY = MOUTH_Y;
  const w = MOUTH_HALF * f.mouth;
  /**
   * Hair grown on the face: lifted off the skin by a thickness that
   * tapers to nothing at the edges of where it grows (`where`, 0 to 1),
   * so it thins out into the painted stubble instead of ending on a
   * ledge; heaped in clumps, rounded with creases between them. Below a
   * millimetre it sinks under the skin
   */
  const grown = (
    where: (x: number, y: number, z: number) => number,
    thickness: (x: number, y: number, z: number) => number,
  ): Primitive => ({
    centre: P(0.05, 0.02, 0),
    radius: 0.13 * k,
    distance: (x, y, z) => {
      const [u, v, q] = [x / k, y / k, z / k];
      const m = where(u, v, q);
      const d = face.distance(x, y, z);
      // A shell over the skin, hollow inside, and nothing where the
      // thickness is under 4 mm less than nothing: a solid would mesh a
      // hidden copy of the face
      if (m <= 0) return Math.max(d + 0.002 * k, 0.003 * k);
      // Tufts drawn out downwards, the way a beard grows
      const clump = lumps(u / 1.2, v / 2.6, q / 1.2);
      const fine = lumps(u / 0.5 + 7.3, v / 1.2, q / 0.5);
      const t =
        m * (thickness(u, v, q) + 0.004 + 0.0016 * clump + 0.0007 * fine);
      return Math.max(d - (t - 0.0052) * k, -d - 0.003 * k);
    },
  });
  const steps: Step[] = [];
  // The moustache: over the upper lip, from under the nose to the lip's
  // edge, thick in the middle, drooping past the corners
  const moustache = grown(
    (u, v, q) => {
      const a = Math.min(1.4, Math.abs(q) / w);
      const bottom = mouthY + 0.0052 - 0.0055 * a * a;
      const top = mouthY + 0.0165 - 0.006 * a * a;
      const jag = 0.0012 * lumps(u * 3, v * 3, q * 3);
      return (
        smooth01((v - bottom + jag) / 0.002) *
        smooth01((top - v + jag) / 0.003) *
        smooth01((w + 0.006 - Math.abs(q)) / 0.004) *
        smooth01((u - 0.088) / 0.006)
      );
    },
    (_u, _v, q) => 0.005 * (1 - 0.3 * Math.min(1, Math.abs(q) / w)),
  );
  steps.push({ shape: moustache, k: 0.002 * k, tag: 2 });
  if (kind === 'beard') {
    // Over the jaw and chin, up the cheeks to a line from the sideburns
    // (where the hair's fade comes down) to the moustache, and under the
    // jaw to the throat's top; thickest under the chin
    const beard = grown(
      (u, v, q) => {
        const jag = 0.006 * lumps(u * 2.2, v * 2.2, q * 2.2);
        const cheek = 0.106 - 0.7 * u - v + jag;
        const ear = u - 0.002 + 0.35 * (v - 0.05) + jag * 0.5;
        const throat = v + 0.045 + 0.5 * (u - 0.05) + jag;
        return (
          smooth01(cheek / 0.018) *
          smooth01(ear / 0.008) *
          smooth01(throat / 0.014)
        );
      },
      (u, v) =>
        0.006 +
        0.015 * smooth01((0.03 - v) / 0.05) * smooth01((u - 0.02) / 0.05),
    );
    steps.push({ shape: beard, k: 0.004 * k, tag: 2 });
  }
  // The lips clear, and a little round them
  steps.push({
    shape: ellipsoid(
      P(0.11, mouthY - 0.0015, 0),
      scaled([0.009, 0.0058, w + 0.0012], k),
    ),
    k: 0.002 * k,
    tag: 2,
    carve: true,
  });
  return new Sculpture(steps);
}

// Helmets -----------------------------------------------------------------

/** The neck base, in the head bone's frame, from the rest pose */
export const neckBaseFrom = (
  neckTop: THREE.Vector3,
  base: THREE.Vector3,
): Vec3 => [base.x - neckTop.x, base.y - neckTop.y, base.z - neckTop.z];
