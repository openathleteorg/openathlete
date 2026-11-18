import * as THREE from 'three';

import { BONE, type Pose, type Proportions } from './anatomy';
import { meshField } from './mesher';
import {
  type Basis,
  Sculpture,
  type Step,
  type Vec3,
  basisAlong,
  ellipsoid,
  roundCone,
  sphere,
} from './sdf';

/**
 * The rider's body, sculpted in its riding pose: torso, legs to the ankles,
 * arms to the wrists (head, hands and feet are their own, finer meshes).
 * Muscles are ellipsoids melted into round-cone limbs: the quads and the
 * calves of a cyclist, the deltoids and the forearms, a chest and a back,
 * all softened to a cartoon's smoothness.
 *
 * Sculpting in the riding pose rather than standing keeps the skinning's
 * work small: through the pedal stroke each joint turns only some thirty
 * degrees either side of where it was sculpted, so the knees and hips stay
 * clean.
 *
 * Each vertex is told where it is on the body (which limb, how far along
 * it, where on the torso), which is all the clothing shader needs: sleeve,
 * shorts and sock lengths, the jersey's pattern, the seams, are drawn from
 * those, so changing them never rebuilds the mesh.
 */

const TAG = { torso: 0, legL: 1, legR: 2, armL: 3, armR: 4 } as const;

const toVec = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];

/** A limb's local frame, at a bone: x along it, y its front, z its side */
function limbFrame(pose: Pose, bone: number, front: THREE.Vector3) {
  const { at, dir } = pose[bone];
  const y = front
    .clone()
    .sub(dir.clone().multiplyScalar(front.dot(dir)))
    .normalize();
  const z = dir.clone().cross(y).normalize();
  const point = (along: number, f = 0, s = 0) =>
    at
      .clone()
      .addScaledVector(dir, along)
      .addScaledVector(y, f)
      .addScaledVector(z, s);
  const basis: Basis = basisAlong(toVec(dir), toVec(y));
  return { at, dir, y, z, point, basis };
}

export interface BodyMesh {
  geometry: THREE.BufferGeometry;
}

export function sculptBody(body: Proportions, rest: Pose): Sculpture {
  const { s, girth: g } = body;
  const steps: Step[] = [];
  const add = (shape: Step['shape'], k: number, tag: number) =>
    steps.push({ shape, k, tag });

  // The torso, in the spine's frame: x up the spine, y the belly (forward
  // and down when leaning), z the left side
  const spine = rest[BONE.pelvis].dir;
  const belly = new THREE.Vector3(spine.y, -spine.x, 0);
  const hip = rest[BONE.pelvis].at;
  const lateral = new THREE.Vector3(0, 0, 1);
  const T = (x: number, y: number, z: number): Vec3 =>
    toVec(
      hip
        .clone()
        .addScaledVector(spine, x * s)
        .addScaledVector(belly, y * s)
        .addScaledVector(lateral, z * s),
    );
  const torsoBasis = basisAlong(toVec(spine), toVec(belly));
  const E = (c: Vec3, r: Vec3) =>
    ellipsoid(c, [r[0] * s, r[1] * s * g, r[2] * s * g], torsoBasis);
  const R = body.torso / s;

  add(E(T(0.02, -0.005, 0), [0.13, 0.1, 0.165]), 0, TAG.torso);
  // Glutes: round, a cyclist's
  for (const z of [-1, 1])
    add(E(T(-0.005, -0.045, z * 0.07), [0.092, 0.072, 0.078]), 0.05, TAG.torso);
  add(E(T(0.3 * R, 0.0, 0), [0.17, 0.098, 0.148]), 0.08, TAG.torso);
  add(E(T(0.64 * R, 0.012, 0), [0.205, 0.118, 0.172]), 0.09, TAG.torso);
  // The back: lats flaring under the shoulders, the traps up to the neck
  for (const z of [-1, 1])
    add(E(T(0.7 * R, -0.035, z * 0.1), [0.15, 0.07, 0.085]), 0.06, TAG.torso);
  add(E(T(0.9 * R, -0.05, 0), [0.11, 0.07, 0.15]), 0.07, TAG.torso);
  // Chest
  for (const z of [-1, 1])
    add(E(T(0.8 * R, 0.07, z * 0.068), [0.08, 0.05, 0.078]), 0.05, TAG.torso);
  // Neck base: the slope of the traps from the shoulders in
  for (const [i, z] of [
    [0, 1],
    [1, -1],
  ] as const) {
    const shoulder = rest[i === 0 ? BONE.upperL : BONE.upperR].at;
    add(
      roundCone(
        T(0.97 * R, -0.03, z * 0.045),
        toVec(shoulder),
        0.05 * s * g,
        0.05 * s * g,
      ),
      0.05,
      TAG.torso,
    );
  }

  // Legs
  for (const side of [1, -1] as const) {
    const tag = side === 1 ? TAG.legL : TAG.legR;
    const forward = new THREE.Vector3(1, 0.25, 0);
    const thigh = limbFrame(
      rest,
      side === 1 ? BONE.thighL : BONE.thighR,
      forward,
    );
    const shin = limbFrame(rest, side === 1 ? BONE.shinL : BONE.shinR, forward);
    const L1 = body.thigh;
    const L2 = body.shin;
    // The inner side of the leg, towards the bike's middle plane
    const inner = (f: ReturnType<typeof limbFrame>) =>
      f.z.z * side > 0 ? -1 : 1;
    const ti = inner(thigh);
    const si = inner(shin);
    const lb = (f: ReturnType<typeof limbFrame>) => f.basis;
    add(
      roundCone(
        toVec(thigh.point(-0.02 * s)),
        toVec(thigh.point(L1)),
        0.088 * s * g,
        0.052 * s * g,
      ),
      0.06,
      tag,
    );
    // Quads: the big front mass, the teardrop above the knee on the inside
    add(
      ellipsoid(
        toVec(thigh.point(L1 * 0.45, 0.025 * s)),
        [0.2 * s, 0.062 * s * g, 0.07 * s * g],
        lb(thigh),
      ),
      0.05,
      tag,
    );
    add(
      ellipsoid(
        toVec(thigh.point(L1 * 0.8, 0.012 * s, ti * 0.028 * s)),
        [0.075 * s, 0.04 * s * g, 0.04 * s * g],
        lb(thigh),
      ),
      0.035,
      tag,
    );
    add(
      ellipsoid(
        toVec(thigh.point(L1 * 0.7, 0.005 * s, -ti * 0.032 * s)),
        [0.11 * s, 0.04 * s * g, 0.035 * s * g],
        lb(thigh),
      ),
      0.035,
      tag,
    );
    // Hamstrings behind
    add(
      ellipsoid(
        toVec(thigh.point(L1 * 0.5, -0.035 * s)),
        [0.17 * s, 0.05 * s * g, 0.06 * s * g],
        lb(thigh),
      ),
      0.05,
      tag,
    );
    // The knee and its cap
    add(sphere(toVec(thigh.point(L1)), 0.044 * s * g), 0.03, tag);
    add(
      ellipsoid(
        toVec(thigh.point(L1 * 0.98, 0.032 * s)),
        [0.026 * s, 0.014 * s, 0.024 * s],
        lb(thigh),
      ),
      0.025,
      tag,
    );
    // Shin, calf (the cyclist's diamond), ankle
    add(
      roundCone(
        toVec(shin.point(0)),
        toVec(shin.point(L2)),
        0.048 * s * g,
        0.031 * s,
      ),
      0.04,
      tag,
    );
    add(
      ellipsoid(
        toVec(shin.point(L2 * 0.3, -0.03 * s, -si * 0.006 * s)),
        [0.13 * s, 0.048 * s * g, 0.046 * s * g],
        lb(shin),
      ),
      0.04,
      tag,
    );
    add(
      ellipsoid(
        toVec(shin.point(L2 * 0.26, -0.025 * s, si * 0.02 * s)),
        [0.1 * s, 0.035 * s * g, 0.03 * s * g],
        lb(shin),
      ),
      0.03,
      tag,
    );
    add(
      ellipsoid(
        toVec(shin.point(L2 * 0.35, 0.02 * s, -si * 0.01 * s)),
        [0.12 * s, 0.022 * s, 0.025 * s * g],
        lb(shin),
      ),
      0.03,
      tag,
    );
    add(sphere(toVec(shin.point(L2)), 0.034 * s), 0.03, tag);
    // Achilles down into the heel, inside the shoe
    add(
      roundCone(
        toVec(shin.point(L2 * 0.75, -0.025 * s)),
        toVec(shin.point(L2 + 0.03 * s, -0.03 * s)),
        0.022 * s,
        0.026 * s,
      ),
      0.02,
      tag,
    );
  }

  // Arms
  for (const side of [1, -1] as const) {
    const tag = side === 1 ? TAG.armL : TAG.armR;
    const upper = limbFrame(
      rest,
      side === 1 ? BONE.upperL : BONE.upperR,
      new THREE.Vector3(0.2, 0.6, 0),
    );
    const fore = limbFrame(
      rest,
      side === 1 ? BONE.foreL : BONE.foreR,
      new THREE.Vector3(0, 1, 0),
    );
    const L1 = body.upper;
    const L2 = body.fore;
    const out = side;
    // Deltoid, capping the shoulder
    add(
      ellipsoid(
        toVec(upper.point(0.03 * s, 0, 0)),
        [0.085 * s, 0.058 * s * g, 0.062 * s * g],
        upper.basis,
      ),
      0.06,
      tag,
    );
    add(
      roundCone(
        toVec(upper.point(0)),
        toVec(upper.point(L1)),
        0.047 * s * g,
        0.034 * s * g,
      ),
      0.04,
      tag,
    );
    // Biceps and triceps
    add(
      ellipsoid(
        toVec(upper.point(L1 * 0.55, 0.02 * s)),
        [0.09 * s, 0.032 * s * g, 0.034 * s * g],
        upper.basis,
      ),
      0.03,
      tag,
    );
    add(
      ellipsoid(
        toVec(upper.point(L1 * 0.45, -0.022 * s)),
        [0.1 * s, 0.034 * s * g, 0.036 * s * g],
        upper.basis,
      ),
      0.03,
      tag,
    );
    add(sphere(toVec(upper.point(L1)), 0.034 * s), 0.025, tag);
    // Forearm: fuller near the elbow, slim at the wrist
    add(
      roundCone(
        toVec(fore.point(0)),
        toVec(fore.point(L2)),
        0.038 * s * g,
        0.024 * s,
      ),
      0.035,
      tag,
    );
    add(
      ellipsoid(
        toVec(fore.point(L2 * 0.27, 0.004 * s, out * 0.006 * s)),
        [0.095 * s, 0.036 * s * g, 0.04 * s * g],
        fore.basis,
      ),
      0.03,
      tag,
    );
    // The wrist runs on into the glove
    add(
      ellipsoid(
        toVec(fore.point(L2 + 0.012 * s)),
        [0.022 * s, 0.017 * s, 0.026 * s],
        fore.basis,
      ),
      0.02,
      tag,
    );
  }
  return new Sculpture(steps);
}

/** Distance along a chain of joints a point lies, and its parameter on the nearest bone */
function along(chain: THREE.Vector3[], p: THREE.Vector3) {
  let best = Infinity;
  let at = 0;
  let travelled = 0;
  for (let i = 0; i + 1 < chain.length; i += 1) {
    const a = chain[i];
    const ab = chain[i + 1].clone().sub(a);
    const length = ab.length();
    const t = Math.min(
      1,
      Math.max(0, p.clone().sub(a).dot(ab) / (length * length)),
    );
    const d = a.clone().addScaledVector(ab, t).distanceTo(p);
    if (d < best) {
      best = d;
      at = travelled + t * length;
    }
    travelled += length;
  }
  return at;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Meshes the body and dresses its vertices: skin weights for the skeleton,
 * and where each vertex is for the clothes
 */
export function meshBody(body: Proportions, rest: Pose): THREE.BufferGeometry {
  const sculpture = sculptBody(body, rest);
  // A box round the rest pose
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const bone of rest)
    for (let k = 0; k < 3; k += 1) {
      const v = bone.at.getComponent(k);
      min[k] = Math.min(min[k], v);
      max[k] = Math.max(max[k], v);
    }
  for (let k = 0; k < 3; k += 1) {
    min[k] -= 0.2 * body.s;
    max[k] += 0.2 * body.s;
  }
  const geometry = meshField(sculpture, {
    min,
    max,
    cell: 0.0085 * body.s,
    relax: 1,
  });
  const position = geometry.getAttribute('position');
  const count = position.count;

  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  // Which part a vertex is on, one-hot: interpolated over a triangle, the
  // clothes blend across a seam instead of jumping a part
  const limb = new Float32Array(count * 3);
  // How far along the nearest leg and the nearest arm every vertex is:
  // continuous across the body, so no seam ever reads a wrong length
  const legAlong = new Float32Array(count);
  const armAlong = new Float32Array(count);
  // Torso: height up the spine (m), angle round it (0 front, ±1 the sides,
  // ±2 the back), and which side
  const torso = new Float32Array(count * 2);

  const p = new THREE.Vector3();
  const spine = rest[BONE.pelvis].dir;
  const belly = new THREE.Vector3(spine.y, -spine.x, 0);
  const hip = rest[BONE.pelvis].at;
  for (let v = 0; v < count; v += 1) {
    p.fromBufferAttribute(position, v);
    const tag = sculpture.tag(p.x, p.y, p.z);
    const weights: [number, number][] = [];
    const rel = p.clone().sub(hip);
    const up = rel.dot(spine);
    const front = rel.dot(belly);
    const lat = rel.z;
    torso[v * 2] = up;
    torso[v * 2 + 1] = Math.atan2(lat, front) / (Math.PI / 2);
    const leftSide = p.z > 0;
    const [lt, lk, lf] = leftSide
      ? [BONE.thighL, BONE.shinL, BONE.footL]
      : [BONE.thighR, BONE.shinR, BONE.footR];
    const [au, af, ah] = leftSide
      ? [BONE.upperL, BONE.foreL, BONE.handL]
      : [BONE.upperR, BONE.foreR, BONE.handR];
    legAlong[v] = along([rest[lt].at, rest[lk].at, rest[lf].at], p);
    armAlong[v] = along([rest[au].at, rest[af].at, rest[ah].at], p);
    if (tag === TAG.torso) {
      limb[v * 3] = 1;
      const chest = smooth(body.torso * 0.22, body.torso * 0.6, up);
      weights.push([BONE.pelvis, 1 - chest], [BONE.chest, chest]);
    } else if (tag === TAG.legL || tag === TAG.legR) {
      const left = tag === TAG.legL;
      const [t, sh, f] = left
        ? [BONE.thighL, BONE.shinL, BONE.footL]
        : [BONE.thighR, BONE.shinR, BONE.footR];
      limb[v * 3 + 1] = 1;
      const knee = rest[sh].at;
      const ankle = rest[f].at;
      legAlong[v] = along([rest[t].at, knee, ankle], p);
      // Hip: the thigh takes over past the joint along the thigh
      const wThigh = smooth(
        -0.04 * body.s,
        0.07 * body.s,
        p.clone().sub(rest[t].at).dot(rest[t].dir),
      );
      // Knee and ankle: across the plane halving the bend
      const kneePlane = rest[t].dir.clone().add(rest[sh].dir).normalize();
      const wShin = smooth(
        -0.035 * body.s,
        0.035 * body.s,
        p.clone().sub(knee).dot(kneePlane),
      );
      const anklePlane = rest[sh].dir
        .clone()
        .add(new THREE.Vector3(0, -1, 0))
        .normalize();
      const wFoot = smooth(
        -0.01 * body.s,
        0.03 * body.s,
        p.clone().sub(ankle).dot(anklePlane),
      );
      weights.push(
        [BONE.pelvis, 1 - wThigh],
        [t, wThigh * (1 - wShin)],
        [sh, wThigh * wShin * (1 - wFoot)],
        [f, wThigh * wShin * wFoot],
      );
    } else {
      const left = tag === TAG.armL;
      const [u, fo, h] = left
        ? [BONE.upperL, BONE.foreL, BONE.handL]
        : [BONE.upperR, BONE.foreR, BONE.handR];
      limb[v * 3 + 2] = 1;
      const elbow = rest[fo].at;
      const wrist = rest[h].at;
      armAlong[v] = along([rest[u].at, elbow, wrist], p);
      const wUpper = smooth(
        -0.05 * body.s,
        0.06 * body.s,
        p.clone().sub(rest[u].at).dot(rest[u].dir),
      );
      const elbowPlane = rest[u].dir.clone().add(rest[fo].dir).normalize();
      const wFore = smooth(
        -0.03 * body.s,
        0.03 * body.s,
        p.clone().sub(elbow).dot(elbowPlane),
      );
      const wristPlane = rest[fo].dir.clone().add(rest[h].dir).normalize();
      const wHand = smooth(
        -0.005 * body.s,
        0.025 * body.s,
        p.clone().sub(wrist).dot(wristPlane),
      );
      weights.push(
        [BONE.chest, 1 - wUpper],
        [u, wUpper * (1 - wFore)],
        [fo, wUpper * wFore * (1 - wHand)],
        [h, wUpper * wFore * wHand],
      );
    }
    weights.sort((a, b) => b[1] - a[1]);
    let total = 0;
    for (let k = 0; k < 4; k += 1) total += weights[k]?.[1] ?? 0;
    for (let k = 0; k < 4; k += 1) {
      skinIndex[v * 4 + k] = weights[k]?.[0] ?? 0;
      skinWeight[v * 4 + k] = (weights[k]?.[1] ?? 0) / (total || 1);
    }
  }
  geometry.setAttribute(
    'skinIndex',
    new THREE.Uint16BufferAttribute(skinIndex, 4),
  );
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(skinWeight, 4),
  );
  geometry.setAttribute('limb', new THREE.BufferAttribute(limb, 3));
  geometry.setAttribute('legAlong', new THREE.BufferAttribute(legAlong, 1));
  geometry.setAttribute('armAlong', new THREE.BufferAttribute(armAlong, 1));
  geometry.setAttribute('torso', new THREE.BufferAttribute(torso, 2));
  return geometry;
}
