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
  intersect,
  roundBox,
  roundCone,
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
  },
  // Square and strong: a broad jaw, a prominent chin, heavy level brows
  {
    jaw: 1.14,
    chin: 1.25,
    cheek: 0.9,
    bones: 1.2,
    nose: 1.08,
    noseTip: 1.05,
    hook: 0.5,
    eye: 0.9,
    tilt: 0.1,
    lips: 0.85,
    mouth: 1.05,
    brow: 1.3,
    arch: 0.2,
    forehead: 0.5,
  },
  // Fine and soft: a narrow jaw, full cheeks, big eyes, fine arched brows
  {
    jaw: 0.88,
    chin: 0.85,
    cheek: 1.12,
    bones: 0.85,
    nose: 0.88,
    noseTip: 0.92,
    hook: 0,
    eye: 1.14,
    tilt: 0.55,
    lips: 1.15,
    mouth: 0.94,
    brow: 0.75,
    arch: 0.85,
    forehead: 0.15,
  },
  // Broad: wide cheekbones and nose, full lips
  {
    jaw: 1.06,
    chin: 0.95,
    cheek: 1.08,
    bones: 1.25,
    nose: 0.95,
    noseTip: 1.3,
    hook: 0,
    eye: 0.98,
    tilt: 0.25,
    lips: 1.25,
    mouth: 1.08,
    brow: 1.1,
    arch: 0.4,
    forehead: 0.35,
  },
  // Long and lean: a long nose with a bump, hollow cheeks, a pointed chin
  {
    jaw: 0.94,
    chin: 1.12,
    cheek: 0.86,
    bones: 1.1,
    nose: 1.2,
    noseTip: 0.9,
    hook: 1,
    eye: 0.94,
    tilt: 0.15,
    lips: 0.9,
    mouth: 0.96,
    brow: 1.05,
    arch: 0.6,
    forehead: 0.6,
  },
  // Round and young: a short nose, round cheeks, open eyes
  {
    jaw: 0.97,
    chin: 0.9,
    cheek: 1.16,
    bones: 0.9,
    nose: 0.85,
    noseTip: 1.05,
    hook: 0,
    eye: 1.08,
    tilt: 0.4,
    lips: 1.05,
    mouth: 0.92,
    brow: 0.9,
    arch: 0.55,
    forehead: 0.2,
  },
];

export const FACE_COUNT = FACES.length;

export const faceOf = (index: number) =>
  FACES[((index % FACES.length) + FACES.length) % FACES.length];

/** The nose's tip, forward, and its base, its height, m, for a 0.265 m head */
export const noseOf = (f: Face) => ({
  tip: 0.1215 + 0.006 * (f.nose - 1),
  base: 0.0405 - 0.004 * (f.nose - 1),
});

/** Half the mouth's width, m, for a 0.265 m head */
export const MOUTH_HALF = 0.0205;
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
      (side) => new THREE.Vector3(0.0845 * k, 0.088 * k, side * 0.035 * k),
    ) as [THREE.Vector3, THREE.Vector3],
  };
}

/** The cranium: hair and helmets are shaped round it */
export const cranium = (k: number): { c: Vec3; r: Vec3 } => ({
  c: [-0.004 * k, 0.11 * k, 0],
  r: [0.106 * k, 0.099 * k, 0.083 * k],
});

/** The forehead's front, flat between the temples, grown by `grow` m */
const forehead = (k: number, grow: number) =>
  ellipsoid(
    [0.062 * k, 0.128 * k, 0],
    [(0.04 + grow) * k, (0.05 + grow) * k, (0.07 + grow) * k],
  );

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
  const half = 0.0178 * (0.95 + 0.05 * f.eye);
  const up = 0.0088 * f.eye;
  const down = 0.0072 * f.eye;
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
  add(ellipsoid(P(0.05, 0.064, 0), S(0.058, 0.062, 0.057 * f.cheek)), 0.03);
  // The muzzle: the dental arch under the lips, rounding the mouth forward
  add(ellipsoid(P(0.083, 0.026, 0), S(0.019, 0.02, 0.026)), 0.02);
  // The jaw: its line from the ear's lobe to the chin, square at the
  // angles for some faces
  add(
    roundBox(
      P(0.044, 0.021, 0),
      S(0.05, 0.022, 0.045 * f.jaw),
      0.022 * k,
      basisEuler(0, 0, -0.06),
    ),
    0.032,
  );
  // The chin: forward and down, its point a little flat
  const chinX = 0.098 + 0.006 * (f.chin - 1);
  const chinY = -0.006 - 0.006 * (f.chin - 1);
  add(
    roundBox(
      P(chinX - 0.008, chinY, 0),
      S(0.013, 0.012, 0.027 * (0.8 + 0.2 * f.jaw)),
      0.011 * k,
    ),
    0.03,
  );
  // The jaw's angles under each ear
  for (const z of [1, -1])
    add(
      ellipsoid(P(0.004, 0.014, z * 0.047 * f.jaw), S(0.024, 0.024, 0.012)),
      0.036,
    );
  // The face's sides, from the cheekbones down to the jaw's angles: one
  // flat plane over the masseter, so the jaw line runs straight from the
  // ear to the chin instead of pinching in under the cheekbones
  for (const z of [1, -1])
    add(
      ellipsoid(
        P(0.04, 0.034, z * 0.046 * (0.9 + 0.1 * f.jaw)),
        S(0.034, 0.032, 0.014),
        basisEuler(0, z * 0.3, 0),
      ),
      0.03,
    );
  // Cheekbones, high under the outer corners of the eyes
  for (const z of [1, -1])
    add(
      ellipsoid(
        P(0.068, 0.066, z * 0.056),
        S(0.022, 0.012 * f.bones, 0.022),
        basisEuler(0, z * 0.5, 0),
      ),
      0.026,
    );
  // The cheeks' flesh under them, down to the jaw: a full face, not a
  // gaunt one, fuller on round faces
  for (const z of [1, -1])
    add(
      ellipsoid(
        P(0.064, 0.042, z * 0.04),
        S(0.024, 0.024, 0.017 * f.cheek),
        basisEuler(0, z * 0.45, 0),
      ),
      0.022,
    );
  // The brow ridge, over both eyes, and the glabella between
  add(
    capsule(P(0.087, 0.105, -0.036), P(0.087, 0.105, 0.036), 0.012 * k),
    0.022,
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
      0.01,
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
      0.012,
    );
    // The opening: from in front of the face back past the eyeball's
    // middle, so the skin stops at the almond and what is left behind it
    // is hidden by the eyeball
    const mid = (open.upper(0) + open.lower(0)) / 2;
    carve(
      ellipsoid(
        [c.x + 0.014 * k, c.y + mid * k, c.z + outward * 0.0004 * k],
        [
          0.024 * k,
          ((open.upper(0) - open.lower(0)) / 2 - 0.0006) * k,
          (open.half - 0.0008) * k,
        ],
        basisEuler(outward * open.upper(1) * 9, 0, 0),
      ),
      0.0045,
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
  if (f.hook > 0)
    add(sphere(P(0.112, 0.074, 0), 0.0062 * k * (0.9 + 0.1 * f.hook)), 0.006);
  add(
    ellipsoid(
      P(tip - 0.002, base + 0.0088, 0),
      S(0.0072, 0.0066, 0.0072 * f.noseTip),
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
        P(tip - 0.0125, base + 0.006, z * 0.0104 * f.noseTip),
        S(0.0068, 0.0055, 0.0048),
        basisEuler(0, z * 0.35, 0),
      ),
      0.0085,
    );
  // The mouth: thin, clean lips, their line a gentle bow; corners tucked.
  // Their colour is painted by the shader, not tagged
  const mouthY = MOUTH_Y;
  const l = f.lips;
  const w = MOUTH_HALF * f.mouth;
  add(
    ellipsoid(
      P(0.1045, mouthY + 0.0034 * l, 0),
      S(0.0056, 0.0035 * l, w),
      basisEuler(0, 0, 0.35),
    ),
    0.004,
  );
  add(
    ellipsoid(
      P(0.1015, mouthY - 0.0046 * l, 0),
      S(0.0058, 0.0048 * l, w * 0.86),
      basisEuler(0, 0, -0.3),
    ),
    0.004,
  );
  // The line between them, rising a little to the corners: at rest, a
  // face that is pleasant rather than glum
  for (const z of [1, -1])
    carve(
      capsule(
        P(0.1085, mouthY, 0),
        P(0.1045, mouthY + MOUTH_LIFT, z * w * 0.95),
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
      0.048 * k * girth,
      0.054 * k * girth,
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

/** A point moved onto a field's surface along its gradient */
function ontoSurface(field: Sculpture, p: THREE.Vector3, lift = 0) {
  const e = 0.0002;
  for (let i = 0; i < 6; i += 1) {
    const d = field.distance(p.x, p.y, p.z) - lift;
    const g = new THREE.Vector3(
      field.distance(p.x + e, p.y, p.z) - field.distance(p.x - e, p.y, p.z),
      field.distance(p.x, p.y + e, p.z) - field.distance(p.x, p.y - e, p.z),
      field.distance(p.x, p.y, p.z + e) - field.distance(p.x, p.y, p.z - e),
    ).normalize();
    p.addScaledVector(g, -d);
  }
  return p;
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

const BROW_REGION: [number, number, number, number] = [0, 1, 0, 0];
/** The ears' inner colour, nearly: the lower lid's rim in shade */
const LOWER_LID_REGION: [number, number, number, number] = [0, 0, 0.8, 0];
/** Lashes and the lash line: the shader's darkest */
const LASH_REGION: [number, number, number, number] = [0, 0, 0, 1];

/**
 * The parts too fine for the field: each eye's lids rolled along the
 * opening's edges, the lash line along the upper one, and the brows, laid
 * on the sculpted skin. Built as tubes, so their edges stay crisp.
 */
export function faceParts(index: number, k: number, field: Sculpture) {
  const f = faceOf(index);
  const eye = eyes(index, k);
  const open = eyeOpening(f);
  const parts: THREE.BufferGeometry[] = [];
  const forward = new THREE.Vector3(1, 0, 0);
  for (const c of eye.centres) {
    const outward = Math.sign(c.z);
    const R = eye.radius + 0.0017 * k;
    const edge = (t: number, which: 'upper' | 'lower', out = 0) => {
      const dy = (which === 'upper' ? open.upper(t) : open.lower(t)) * k;
      const dz = outward * t * open.half * k;
      // On the eyeball, a little proud of it
      const dx = Math.sqrt(Math.max(0, R * R - dy * dy - dz * dz));
      return new THREE.Vector3(c.x + dx + out, c.y + dy, c.z + dz);
    };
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
        line('upper', -1, 1, 0.0004 * k),
        (t) =>
          (0.0017 + 0.0008 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.85))) *
          k,
        () => forward,
        LASH_REGION,
        0.9,
      ),
    );
    // The lower lid: a fine rim, its wet inner edge pinker
    parts.push(
      ribbon(
        line('lower', -1, 1, 0.0002 * k),
        (t) => (0.0006 + 0.0003 * Math.sin(Math.PI * t)) * k,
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
      inner.x - 0.0009 * k,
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
    // The brow: a bold stroke close over the eye, nearly level from its
    // square inner end, rising gently to an angle two thirds out, then
    // tapering down: low, straight brows read calm and sure of themselves
    const brow: THREE.Vector3[] = [];
    const ANGLE = 0.66;
    for (let i = 0; i <= 24; i += 1) {
      const t = i / 24;
      const z = c.z + outward * (-0.017 + 0.04 * t) * k;
      const rise =
        t < ANGLE
          ? Math.sin((Math.PI / 2) * (t / ANGLE))
          : 1 - 1.7 * Math.pow((t - ANGLE) / (1 - ANGLE), 1.3);
      const y = c.y + (0.0128 + 0.0036 * (0.4 + 0.6 * f.arch) * rise) * k;
      brow.push(
        ontoSurface(field, new THREE.Vector3(c.x + 0.03 * k, y, z), 0.0009 * k),
      );
    }
    parts.push(
      ribbon(
        brow,
        (t) =>
          0.0043 *
            Math.pow(Math.sin(Math.PI * Math.min(1, 0.04 + t * 0.97)), 0.18) *
            (1 - 0.6 * Math.pow(t, 1.6)) *
            k *
            f.brow +
          0.0003 * k,
        () => forward,
        BROW_REGION,
        0.32,
        10,
      ),
    );
  }
  return parts;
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
  const sculpture = sculptHead(index, k, neckBase, girth, false);
  const skin = meshTagged(
    sculpture,
    [
      Math.min(-0.14 * k, neckBase[0] - 0.08 * k),
      Math.min(-0.1 * k, neckBase[1] - 0.08 * k),
      -0.13 * k,
    ],
    [0.17 * k, 0.23 * k, 0.13 * k],
    0.003 * k,
  );
  return mergeGeometries([
    skin,
    ...faceParts(index, k, sculpture),
    ...earGeometry(k),
  ])!;
}

/** An eyeball, its pupil looking along +x */
export function eyeGeometry(radius: number) {
  const g = new THREE.SphereGeometry(radius, 40, 28);
  g.rotateZ(-Math.PI / 2);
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
  // Directions on the skull: the crown, the hairline round the face
  const crown = V(-0.45, 0.9, 0);
  const hairline = (z: number) => V(0.9, 0.42 - 0.25 * z * z, z * 0.9);
  const thick = 0.0055;
  // The layer over the scalp, under the locks: no scalp shows between them
  const cap = ellipsoid(head.c, [
    head.r[0] + thick * k,
    head.r[1] + thick * k,
    head.r[2] + thick * k,
  ]);
  const front = halfSpace(P(0.0, 0.096, 0), [0.55, -1, 0]);
  const nape = halfSpace(P(0, 0.03, 0), [0.32, -1, 0]);
  // Over the ears the hairline rises, and the sideburns come down in front
  const ears = (z: number) =>
    ellipsoid(P(-0.015, 0.073, z * 0.085), scaled([0.028, 0.039, 0.03], k));
  if (style === 'curly') {
    // Tight curls cut short at the sides and the back, left long on top:
    // one springy mass whose thickness swells from a few millimetres over
    // the ears to three centimetres over the crown, its surface heaped in
    // clumps a centimetre or so across. The coils within the clumps are
    // the shader's (see hairMaterial)
    const [cx, cy, cz] = head.c;
    const [rx, ry, rz] = head.r;
    const mass: Primitive = {
      centre: head.c,
      radius: (Math.max(rx, ry, rz) + 0.05 * k) * 1.2,
      distance: (x, y, z) => {
        const qx = (x - cx) / rx;
        const qy = (y - cy) / ry;
        const qz = (z - cz) / rz;
        const q = Math.hypot(qx, qy, qz);
        const up = qy / Math.max(q, 1e-6);
        const ahead = qx / Math.max(q, 1e-6);
        // Thick on top, a little forward of the crown; faded at the sides
        // From the temples up the mass swells steadily: a rounded crown,
        // never a cap with straight sides
        const top = smooth01((up + 0.05) / 1.0) * (0.85 + 0.15 * ahead);
        const t = 0.004 + 0.028 * top;
        const clumps =
          lumps(x / k / 2.2, y / k / 2.2, z / k / 2.2) * 0.65 +
          lumps(x / k / 1.1 + 3.1, y / k / 1.1, z / k / 1.1) * 0.35;
        return (
          (q - 1) * Math.min(rx, ry, rz) -
          (t + (0.001 + 0.009 * top) * clumps) * k
        );
      },
    };
    add(intersect([mass, front, nape], 0.008 * k), 0);
    add(intersect([forehead(k, thick), front], 0.012 * k), 0.02);
  } else {
    // The forehead stands proud of the cranium: the hair follows it there
    add(intersect([cap, front, nape], 0.016 * k), 0);
    add(intersect([forehead(k, thick), front], 0.012 * k), 0.02);
  }
  steps.push({ shape: ears(1), k: 0.01 * k, tag: 0, carve: true });
  steps.push({ shape: ears(-1), k: 0.01 * k, tag: 0, carve: true });

  if (style === 'short' || style === 'messy') {
    // Combed forward and up from the crown, swept to the right, the
    // fringe lifting into a quiff; the sides and back short and neat
    const wild = style === 'messy' ? 1 : 0;
    for (let i = 0; i < 26; i += 1) {
      const z = -0.95 + (1.9 * i) / 25 + (rand() - 0.5) * 0.08;
      const start = crown.clone().add(V(rand() * 0.15, 0, z * 0.25));
      // Ending just behind the hairline, lifted: the fringe stands up and
      // back, never over the forehead
      const end = hairline(z).add(
        V(-0.12, 0.2 + wild * rand() * 0.15, -0.15 * (1 - Math.abs(z))),
      );
      lock(
        start,
        end,
        0.013 + rand() * 0.004,
        0.007,
        0.01 + rand() * 0.004 + wild * 0.006,
        0.012 + wild * rand() * 0.012,
      );
    }
    for (let i = 0; i < 22; i += 1) {
      // Sides and back: from the crown down, short
      const a = Math.PI * (0.25 + (1.5 * i) / 21);
      const start = crown.clone().add(V(-0.1, 0, 0));
      const end = V(
        Math.cos(a) * 0.6 - 0.25,
        -0.05 + wild * rand() * 0.1,
        Math.sin(a) * 1.0,
      );
      if (end.x > 0.1) continue;
      lock(
        start,
        end,
        0.012,
        0.005,
        0.009 + wild * 0.004,
        wild * rand() * 0.01,
      );
    }
  }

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
    for (let i = 0; i < 24; i += 1) {
      const z = -1 + (2 * i) / 23;
      const start = hairline(z).add(V(-0.08, 0, 0));
      lock(
        start,
        tie.clone().add(V(0, 0, z * 0.12)),
        0.011,
        0.008,
        0.007,
        0,
        0.005,
      );
    }
    for (let i = 0; i < 12; i += 1) {
      // Over the ears and the nape, up to the tie
      const a = Math.PI * (0.55 + (0.9 * i) / 11);
      const start = V(Math.cos(a) * 0.7, 0.05, Math.sin(a) * 1.1);
      lock(start, tie, 0.011, 0.008, 0.006, 0, 0.005);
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
      const a = Math.PI * (0.15 + (0.85 * Math.floor(i / 2)) / 14);
      const end = V(Math.cos(a) * 0.9 - 0.1, 0.0, side * Math.sin(a) * 1.05);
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
  const face = sculptHead(index, k, [-0.03 * k, -0.09 * k, 0], 1);
  const P = (x: number, y: number, z: number): Vec3 => [x * k, y * k, z * k];
  const mouthY = MOUTH_Y;
  const w = MOUTH_HALF * f.mouth;
  // Lifted by the hair's thickness, tufted: a lumpy surface, not a mask
  const grown = (t: number): Primitive => ({
    centre: P(0.06, 0.02, 0),
    radius: 0.12 * k,
    distance: (x, y, z) => {
      const tuft = lumps(x / k, y / k, z / k);
      return face.distance(x, y, z) - (t + 0.0011 * tuft) * k;
    },
  });
  const steps: Step[] = [];
  // The moustache: a band over the upper lip, from under the nose to the
  // lip's edge, thick in the middle, drooping past the corners
  const band: Primitive = {
    centre: P(0.1, mouthY, 0),
    radius: Infinity,
    distance: (_x, y, z) => {
      const u = Math.min(1.4, Math.abs(z) / (w * k));
      // Its lower edge droops past the corners, its upper edge thins there
      const bottom = (mouthY + 0.0058 - 0.0055 * u * u) * k;
      const top = (mouthY + 0.0165 - 0.006 * u * u) * k;
      return Math.max(bottom - y, y - top, Math.abs(z) - (w + 0.005) * k);
    },
  };
  const moustache = intersect(
    [grown(0.0042), band, halfSpace(P(0.092, 0, 0), [-1, 0, 0])],
    0.0025 * k,
  );
  steps.push({ shape: moustache, k: 0.002 * k, tag: 0 });
  if (kind === 'beard') {
    // Over the jaw and chin, up the cheeks to the line from the
    // sideburns to the moustache, the throat's top under the jaw
    const beard = intersect(
      [
        grown(0.006),
        // Below the cheek line, rising towards the ears
        halfSpace(P(0, 0.07, 0), [0.44, 1, 0]),
        // In front of the ears, the sideburns slanting forward downwards
        halfSpace(P(0.004, 0.05, 0), [-1, -0.35, 0]),
        // Under the chin, but not far down the throat
        halfSpace(P(0.05, -0.04, 0), [-0.5, -1, 0]),
      ],
      0.008 * k,
    );
    steps.push({ shape: beard, k: 0.004 * k, tag: 0 });
    // The lips clear, and a little round them
    steps.push({
      shape: ellipsoid(
        P(0.11, mouthY - 0.0015, 0),
        scaled([0.008, 0.0058, w + 0.0012], k),
      ),
      k: 0.002 * k,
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
