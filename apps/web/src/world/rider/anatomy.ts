import * as THREE from 'three';

import { BAR_RADIUS, FOREARM, WRIST_AT, gripCentre } from './extremities';
import type { BikeFit, Grip, Posture } from './spec';

/**
 * The rider's skeleton and how it sits on a bike. Proportions follow a
 * real cyclist's (thigh about a quarter of the height, the head a little
 * large for a cartoon), scaled by height and filled out by build. Posing
 * is inverse kinematics from the bike's contact points: the hips over the
 * saddle, the feet on the pedals through the pedal stroke, the hands on
 * the hoods, the torso leaning as far as the reach needs.
 *
 * Bones are flat (all children of the rider), each placed at its joint and
 * turned from its rest frame to its posed frame, so a vertex's skinning is
 * simply posed + rotation × (rest vertex − rest joint).
 */

export const BONES = [
  'pelvis',
  'chest',
  'head',
  'thighL',
  'shinL',
  'footL',
  'thighR',
  'shinR',
  'footR',
  'upperL',
  'foreL',
  'handL',
  'upperR',
  'foreR',
  'handR',
] as const;
export type BoneName = (typeof BONES)[number];
export const BONE = Object.fromEntries(
  BONES.map((name, i) => [name, i]),
) as Record<BoneName, number>;

export interface Proportions {
  height: number;
  /** Girth, from slim to sturdy */
  girth: number;
  /** Scale of lengths from the 1.78 m reference */
  s: number;
  thigh: number;
  shin: number;
  upper: number;
  fore: number;
  /** Hip joint centre to the shoulder line, m */
  torso: number;
  hipHalf: number;
  shoulderHalf: number;
  /** Top of the head to the chin */
  head: number;
  /** Ankle joint to the pedal spindle, in the foot's frame (forward, up) */
  ankleToSpindle: [number, number];
  /** Wrist to the hood's grip point, in the hand's frame */
  wristToGrip: [number, number];
}

export function proportions(height: number, build: number): Proportions {
  const s = height / 1.78;
  return {
    height,
    girth: 0.9 + 0.28 * build,
    s,
    thigh: 0.435 * s,
    shin: 0.43 * s,
    upper: 0.3 * s,
    fore: 0.262 * s,
    torso: 0.5 * s,
    hipHalf: (0.085 + 0.012 * build) * s,
    shoulderHalf: (0.168 + 0.02 * build) * s,
    // A cartoon head: about a sixth of the height, a little more for small riders
    head: 0.265 * Math.pow(s, 0.7),
    ankleToSpindle: [0.112 * s, -0.098 * s],
    // The wrist joint on the forearm's axis, where it enters the hand: the
    // back of the hand then runs on from the forearm's, flush
    wristToGrip: [0.085 * s, -0.023 * s],
  };
}

/** A bone's pose: where its joint is, and its frame (forward, side) */
export interface BonePose {
  at: THREE.Vector3;
  dir: THREE.Vector3;
  side: THREE.Vector3;
}

export type Pose = BonePose[];

/** Where the rider sits on the bike: worked out once per bike */
/** What a posture changes: the grip, the arms' reach, standing, the effort */
export interface Stance {
  grip: 'hoods' | 'tops' | 'drops';
  /** The arms' reach from shoulder to wrist, of their full length */
  reach: number;
  /** 0 seated to 1 out of the saddle */
  stand: number;
  /** The effort it is ridden with, 0 to 1 */
  effort: number;
  /** The head tipped up to look ahead, rad: more the lower the back */
  nod: number;
}

export const STANCES: Record<Posture, Stance> = {
  hoods: { grip: 'hoods', reach: 0.92, stand: 0, effort: 0.3, nod: 0 },
  // Sitting up, hands either side of the stem, relaxed
  tops: { grip: 'tops', reach: 0.96, stand: 0, effort: 0.15, nod: -0.05 },
  // Low on the drops, elbows bent deep, the back flat
  aero: { grip: 'drops', reach: 0.8, stand: 0, effort: 0.55, nod: -0.12 },
  // Out of the saddle on the hoods, rocking the bike
  climb: { grip: 'hoods', reach: 0.86, stand: 0.85, effort: 0.7, nod: 0.05 },
  // Out of the saddle on the drops, everything into it
  sprint: { grip: 'drops', reach: 0.9, stand: 1, effort: 1, nod: -0.1 },
};

export interface Seat {
  hip: THREE.Vector3;
  /** Spine direction, hip to shoulders, at rest */
  spine: THREE.Vector3;
  shoulders: [THREE.Vector3, THREE.Vector3];
  /** What the hands hold */
  grip: GripName;
  /** 0 seated to 1 out of the saddle */
  stand: number;
}

export type GripName = 'hoods' | 'tops' | 'drops';

/** A seat between two others, `t` of the way */
export function blendSeat(a: Seat, b: Seat, t: number): Seat {
  const l = (p: THREE.Vector3, q: THREE.Vector3) => p.clone().lerp(q, t);
  return {
    hip: l(a.hip, b.hip),
    spine: l(a.spine, b.spine).normalize(),
    shoulders: [
      l(a.shoulders[0], b.shoulders[0]),
      l(a.shoulders[1], b.shoulders[1]),
    ],
    grip: t < 0.5 ? a.grip : b.grip,
    stand: a.stand + (b.stand - a.stand) * t,
  };
}

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** The foot's pitch through the stroke, rad: heel dropping at the front, toe down at the back */
export const footPitch = (pedalAngle: number) =>
  -0.24 + 0.15 * Math.cos(pedalAngle + 0.45);

/** A pedal's centre for the crank angle (0 = forward, turning forward = down) */
export function pedalAt(fit: BikeFit, angle: number, side: 1 | -1) {
  return v3(
    fit.bottomBracket.x + Math.cos(angle) * fit.crankLength,
    fit.bottomBracket.y - Math.sin(angle) * fit.crankLength,
    side * fit.pedalOffset,
  );
}

/** The ankle over a pedal, the foot at its pitch */
function ankleOver(body: Proportions, pedal: THREE.Vector3, pitch: number) {
  const [f, u] = body.ankleToSpindle;
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  // The spindle sits at f along the foot and u below it: undo that
  return v3(pedal.x - (f * c - u * s), pedal.y - (f * s + u * c), pedal.z);
}

/**
 * Two-bone inverse kinematics: the middle joint for a chain from `a` to
 * `c`, bending towards `pole`. Returns the joint and the bend's axis.
 */
export function twoBone(
  a: THREE.Vector3,
  c: THREE.Vector3,
  l1: number,
  l2: number,
  pole: THREE.Vector3,
) {
  const ac = c.clone().sub(a);
  const d = Math.min(
    Math.max(ac.length(), Math.abs(l1 - l2) + 1e-4),
    (l1 + l2) * 0.9995,
  );
  const u = ac.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const up = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const v = pole
    .clone()
    .sub(u.clone().multiplyScalar(pole.dot(u)))
    .normalize();
  const joint = a.clone().addScaledVector(u, along).addScaledVector(v, up);
  const axis = u.clone().cross(v).normalize();
  return { joint, axis, end: a.clone().addScaledVector(u, d) };
}

/** Where the rider sits for a bike: hips, lean, shoulders, hands */
export function seat(
  body: Proportions,
  fit: BikeFit,
  stance: Stance = STANCES.hoods,
): Seat {
  const { s } = body;
  // The hip joints sit above and a little ahead of the saddle's nose-to-tail
  // middle; out of the saddle, well forward and up over the cranks
  const hip = fit.saddle
    .clone()
    .add(v3(0.03 * s, 0.085 * s, 0))
    .add(v3(0.2 * s, 0.13 * s, 0).multiplyScalar(stance.stand));
  // Lower the hips if the leg would have to straighten fully at the bottom
  const reach = (h: THREE.Vector3) => {
    let worst = 0;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
      const ankle = ankleOver(body, pedalAt(fit, a, 1), footPitch(a));
      worst = Math.max(worst, ankle.distanceTo(v3(h.x, h.y, fit.pedalOffset)));
    }
    return worst;
  };
  // Standing, the legs nearly straighten at the bottom of the stroke
  const limit = (0.965 + 0.02 * stance.stand) * (body.thigh + body.shin);
  for (let i = 0; i < 60 && reach(hip) > limit; i += 1)
    hip.add(v3(0.0035 * (1 - stance.stand), -0.01, 0).multiplyScalar(s));

  // Roughly where the wrists will be, behind and above what the hands hold
  const wrists = gripsOf(fit)[stance.grip].map((g) =>
    g.centre.clone().add(v3(-0.075 * s, 0.03 * s, 0)),
  ) as [THREE.Vector3, THREE.Vector3];

  // The lean: as much as puts the shoulders the stance's reach from the
  // wrists, elbows bent as much as it says
  const arm = (body.upper + body.fore) * stance.reach;
  let low = 0.15;
  let high = 1.35;
  const shoulderAt = (angle: number, side: 1 | -1) =>
    hip
      .clone()
      .add(v3(Math.cos(angle) * body.torso, Math.sin(angle) * body.torso, 0))
      .setZ(side * body.shoulderHalf);
  for (let i = 0; i < 40; i += 1) {
    const mid = (low + high) / 2;
    const d = shoulderAt(mid, 1).distanceTo(wrists[0]);
    // Raising the torso moves the shoulders away from the bars
    if (d > arm) high = mid;
    else low = mid;
  }
  const lean = (low + high) / 2;
  const spine = v3(Math.cos(lean), Math.sin(lean), 0);
  return {
    hip,
    spine,
    shoulders: [shoulderAt(lean, 1), shoulderAt(lean, -1)],
    grip: stance.grip,
    stand: stance.stand,
  };
}

/** Small motions layered on the pose */
export interface Life {
  /** Torso roll, rad: side to side with the stroke */
  roll: number;
  /** Chest rise with the breath, m */
  breath: number;
  /** Head turn, rad */
  look: number;
  /** Extra lean forward with the effort, rad */
  dig: number;
  /** The hips rising and settling on the saddle with the stroke, m */
  bob?: number;
  /** The hips shifting across the saddle, m (+ to the left) */
  sway?: number;
  /** The shoulders drawn forward and back as the arms pull, m */
  pull?: number;
  /** The head nodding, rad (+ up) */
  nod?: number;
  /** Added to the feet's pitch, rad: the heels up when standing */
  tip?: number;
}

export const STILL: Life = { roll: 0, breath: 0, look: 0, dig: 0 };

/** The fit's grips, or ones guessed from its hoods and drops */
export function gripsOf(fit: BikeFit): Record<GripName, [Grip, Grip]> {
  if (fit.grips) return fit.grips;
  const pair = (make: (i: 0 | 1, side: 1 | -1) => Grip): [Grip, Grip] => [
    make(0, 1),
    make(1, -1),
  ];
  return {
    hoods: pair((i) => ({
      centre: fit.hoods[i].clone().add(v3(0.011, -0.029, 0)),
      axis: v3(0, 0, 1),
      radius: 0.019,
      back: v3(-0.2, 1, 0).normalize(),
    })),
    tops: pair((i, side) => ({
      centre: fit.hoods[i]
        .clone()
        .add(v3(-0.072, -0.035, 0))
        .setZ(side * 0.135),
      axis: v3(0, 0, 1),
      radius: BAR_RADIUS,
      back: v3(-0.35, 1, 0).normalize(),
    })),
    drops: pair((i, side) => ({
      centre: fit.drops[i].clone().add(v3(0.015, 0.0015, 0)),
      axis: v3(-1, -0.04, 0).normalize(),
      radius: BAR_RADIUS,
      back: v3(0, 0.6, side * 0.8).normalize(),
    })),
  };
}

/** A hand's pose: its wrist, the way along it, the way out of its little finger's side */
export interface HandPose {
  at: THREE.Vector3;
  dir: THREE.Vector3;
  side: THREE.Vector3;
}

/** How a hand sits on a grip: rolled round the bar, turned along it */
export interface HandFit {
  roll: number;
  yaw: number;
}

const FOREARM_V = v3(...FOREARM).normalize();

/**
 * A hand on a grip: its fingers round the bar (see gripCentre), the
 * knuckles along it, rolled round it and turned a little along it so the
 * forearm comes into the wrist as straight as it can from the shoulder,
 * as a rider's wrist settles. `fit` is the last frame's, refined from
 */
function handOn(
  body: Proportions,
  grip: Grip,
  side: 1 | -1,
  shoulder: THREE.Vector3,
  pole: THREE.Vector3,
  start: HandFit,
): { pose: HandPose; fit: HandFit } {
  const { s } = body;
  // Across the knuckles: along the bar, pointing left on the hoods and the
  // tops; on the drops, the thumb forward
  const a = grip.axis.clone().normalize();
  const z0 =
    Math.abs(a.z) > 0.7
      ? a.clone().multiplyScalar(Math.sign(a.z))
      : a.clone().multiplyScalar(side);
  const y0 = grip.back
    .clone()
    .addScaledVector(z0, -grip.back.dot(z0))
    .normalize();
  const c = gripCentre(grip.radius);
  // The grip's centre from the wrist, in the hand's frame (the right hand
  // is the left mirrored across z)
  const local = v3(
    (c[0] - WRIST_AT[0]) * s,
    (c[1] - WRIST_AT[1]) * s,
    (c[2] - WRIST_AT[2]) * s * side,
  );
  const reach = body.upper + body.fore;
  const place = (f: HandFit) => {
    const y = y0.clone().applyAxisAngle(z0, f.roll);
    const z = z0.clone().applyAxisAngle(y, f.yaw);
    const x = y.clone().cross(z).normalize();
    const at = grip.centre
      .clone()
      .addScaledVector(x, -local.x)
      .addScaledVector(y, -local.y)
      .addScaledVector(z, -local.z);
    return { at, x, y, z };
  };
  const cost = (f: HandFit) => {
    const { at, x, y, z } = place(f);
    const d = at.distanceTo(shoulder);
    let e = d > reach * 0.995 ? (d - reach * 0.995) * 200 : 0;
    const ik = twoBone(shoulder, at, body.upper, body.fore, pole);
    const up = ik.joint.clone().sub(at).normalize();
    const want = v3(FOREARM_V.x, FOREARM_V.y, FOREARM_V.z * side);
    const got = v3(up.dot(x), up.dot(y), up.dot(z));
    e += 1 - got.dot(want);
    // The back of the hand where it naturally faces, the turn small
    e += 0.25 * (1 - y.dot(grip.back)) + 0.3 * f.yaw * f.yaw;
    return e;
  };
  // Refined from the last frame's: steady from one frame to the next
  let best = { ...start };
  let bestCost = cost(best);
  for (let step = 0.16; step > 0.004; step /= 2)
    for (let pass = 0; pass < 3; pass += 1) {
      let moved = false;
      for (const [dr, dy] of [
        [step, 0],
        [-step, 0],
        [0, step],
        [0, -step],
      ]) {
        const f = {
          roll: Math.max(-1.2, Math.min(1.2, best.roll + dr)),
          yaw: Math.max(-0.7, Math.min(0.7, best.yaw + dy)),
        };
        const e = cost(f);
        if (e < bestCost - 1e-6) {
          best = f;
          bestCost = e;
          moved = true;
        }
      }
      if (!moved) break;
    }
  const { at, x, z } = place(best);
  return { pose: { at, dir: x, side: z }, fit: best };
}

/**
 * Where each hand is going, as the posture changes: from one grip to
 * another, `t` of the way; lifted off the bar between them
 */
export interface HandMove {
  from: GripName;
  to: GripName;
  t: number;
}

/** Each hand's fit on each grip, carried from frame to frame */
export type HandMemory = Map<string, HandFit>;

/**
 * The whole pose for a crank angle. `legs` overrides each leg's own crank
 * angle: the rest pose puts both feet at the same point of the stroke so
 * the body is sculpted symmetrical.
 */
export function solve(
  body: Proportions,
  fit: BikeFit,
  place: Seat,
  crank: number,
  life: Life = STILL,
  legs?: [number, number],
  hands?: { moves: [HandMove, HandMove]; memory: HandMemory },
): Pose {
  const { s } = body;
  const lateral = v3(0, 0, 1);
  // Pelvis and chest: rolled with the stroke, leaning with the effort
  const roll = new THREE.Quaternion().setFromAxisAngle(place.spine, life.roll);
  const dig = new THREE.Quaternion().setFromAxisAngle(lateral, -life.dig);
  const spine = place.spine.clone().applyQuaternion(dig);
  const pelvisSide = lateral
    .clone()
    .applyQuaternion(
      new THREE.Quaternion().setFromAxisAngle(place.spine, life.roll * 0.4),
    );
  const chestSide = lateral.clone().applyQuaternion(roll);
  const hip = place.hip.clone().add(v3(0, life.bob ?? 0, life.sway ?? 0));
  const chestAt = hip.clone().addScaledVector(spine, body.torso * 0.45);
  const breathe = v3(-spine.y, spine.x, 0).multiplyScalar(life.breath);

  const pose: Pose = [];
  pose[BONE.pelvis] = { at: hip.clone(), dir: spine.clone(), side: pelvisSide };
  pose[BONE.chest] = {
    at: chestAt.clone().add(breathe),
    dir: spine.clone(),
    side: chestSide,
  };

  // Shoulders follow the chest's roll and breath
  const shoulderOf = (i: 0 | 1) => {
    const rest = place.shoulders[i].clone().sub(place.hip);
    return (
      hip
        .clone()
        .add(rest.applyQuaternion(dig).applyQuaternion(roll))
        .add(breathe.clone().multiplyScalar(0.6))
        // The pushing side's shoulder drawn back a little as that hand pulls
        .add(v3((life.pull ?? 0) * (i === 0 ? 1 : -1), 0, 0))
    );
  };

  // The head: the neck carries on the line of the back, forward of the
  // shoulders rather than above them, the head tipped up to look down the
  // road, as a rider's on the hoods
  const shoulderMid = shoulderOf(0).add(shoulderOf(1)).multiplyScalar(0.5);
  // The lower the back, the further the head is carried forward, out
  // along the line of the back, rather than craned up over the shoulders
  const low = Math.max(
    0,
    Math.min(1, (0.75 - Math.atan2(spine.y, spine.x)) / 0.45),
  );
  const neckTop = shoulderMid
    .clone()
    .addScaledVector(spine, (0.07 + 0.03 * low) * s)
    .add(v3((0.035 + 0.015 * low) * s, (0.045 - 0.02 * low) * s, 0));
  const nod = life.nod ?? 0;
  const lookDir = v3(
    Math.cos(life.look) * Math.cos(nod),
    Math.sin(nod),
    -Math.sin(life.look) * Math.cos(nod),
  );
  pose[BONE.head] = {
    at: neckTop,
    dir: lookDir,
    side: v3(Math.sin(life.look), 0, Math.cos(life.look)),
  };

  // Legs: hip to ankle by IK, the foot pitched for the stroke
  for (const [i, side] of [
    [0, 1],
    [1, -1],
  ] as const) {
    const angle = legs ? legs[i] : crank + (side === 1 ? Math.PI : 0);
    const pedal = pedalAt(fit, angle, side);
    const pitch = footPitch(angle) + (life.tip ?? 0);
    const ankle = ankleOver(body, pedal, pitch);
    const hipJoint = hip
      .clone()
      .add(pelvisSide.clone().multiplyScalar(side * body.hipHalf));
    // Knees forward, a touch out: never knocking the top tube
    const pole = v3(1, 0.25, side * 0.12);
    const ik = twoBone(hipJoint, ankle, body.thigh, body.shin, pole);
    const axis = ik.axis;
    const thighDir = ik.joint.clone().sub(hipJoint).normalize();
    const shinDir = ik.end.clone().sub(ik.joint).normalize();
    const footDir = v3(Math.cos(pitch), Math.sin(pitch), 0);
    const names =
      side === 1
        ? (['thighL', 'shinL', 'footL'] as const)
        : (['thighR', 'shinR', 'footR'] as const);
    pose[BONE[names[0]]] = { at: hipJoint, dir: thighDir, side: axis.clone() };
    pose[BONE[names[1]]] = { at: ik.joint, dir: shinDir, side: axis.clone() };
    pose[BONE[names[2]]] = { at: ik.end, dir: footDir, side: v3(0, 0, 1) };
  }

  // Arms: each hand on its grip (or on its way to the next), the arm from
  // the shoulder to its wrist by IK, the elbow bent down and a little out
  const grips = gripsOf(fit);
  const memory = hands?.memory ?? new Map<string, HandFit>();
  for (const [i, side] of [
    [0, 1],
    [1, -1],
  ] as const) {
    const shoulder = shoulderOf(i);
    const pole = v3(-0.05, -0.85, side * 0.35);
    const move = hands?.moves[i] ?? { from: place.grip, to: place.grip, t: 1 };
    const on = (name: GripName) => {
      const key = `${i}|${name}`;
      const { pose: held, fit: settled } = handOn(
        body,
        grips[name][i],
        side,
        shoulder,
        pole,
        memory.get(key) ?? { roll: 0, yaw: 0 },
      );
      memory.set(key, settled);
      return held;
    };
    let hand: HandPose;
    if (move.from === move.to || move.t >= 1) hand = on(move.to);
    else if (move.t <= 0) hand = on(move.from);
    else {
      // Off one grip and onto the other: along a curve lifted off the bar,
      // the hand turning on the way
      const a = on(move.from);
      const b = on(move.to);
      const e = move.t * move.t * (3 - 2 * move.t);
      const qa = frame(a.dir, a.side);
      const qb = frame(b.dir, b.side);
      const q = qa.clone().slerp(qb, e);
      const lift = v3(-0.35, 1, 0)
        .normalize()
        .multiplyScalar(0.06 * s * Math.sin(Math.PI * move.t));
      hand = {
        at: a.at.clone().lerp(b.at, e).add(lift),
        dir: v3(1, 0, 0).applyQuaternion(q),
        side: v3(0, 0, 1).applyQuaternion(q),
      };
    }
    const ik = twoBone(shoulder, hand.at, body.upper, body.fore, pole);
    const names =
      side === 1
        ? (['upperL', 'foreL', 'handL'] as const)
        : (['upperR', 'foreR', 'handR'] as const);
    pose[BONE[names[0]]] = {
      at: shoulder,
      dir: ik.joint.clone().sub(shoulder).normalize(),
      side: ik.axis.clone(),
    };
    pose[BONE[names[1]]] = {
      at: ik.joint,
      dir: ik.end.clone().sub(ik.joint).normalize(),
      side: ik.axis.clone(),
    };
    pose[BONE[names[2]]] = { at: ik.end, dir: hand.dir, side: hand.side };
  }
  return pose;
}

/** A frame as a rotation: x along `dir`, z along `side` (made orthogonal) */
export function frame(dir: THREE.Vector3, side: THREE.Vector3) {
  const x = dir.clone().normalize();
  const z = side
    .clone()
    .sub(x.clone().multiplyScalar(side.dot(x)))
    .normalize();
  const y = z.clone().cross(x);
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(x, y, z),
  );
}

/** How a figure stands by the road (see standing) */
export type Standing = 'watch' | 'cheer' | 'clap' | 'wave';

/**
 * A pose on foot, off the bike, for the fans and the villagers: standing
 * on y = 0, facing +x, as the riders face. Watching with the arms down,
 * cheering with both fists up, clapping in front of the chest, or waving
 * one arm high
 */
export function standing(body: Proportions, kind: Standing): Pose {
  const { s } = body;
  const lateral = v3(0, 0, 1);
  const ankleY = 0.075 * s;
  // The legs a touch bent, the weight back on the heels
  const hip = v3(-0.01 * s, ankleY + 0.985 * (body.thigh + body.shin), 0);
  const spine = v3(0.05, 1, 0).normalize();
  const pose: Pose = [];
  pose[BONE.pelvis] = { at: hip.clone(), dir: spine.clone(), side: lateral };
  pose[BONE.chest] = {
    at: hip.clone().addScaledVector(spine, body.torso * 0.45),
    dir: spine.clone(),
    side: lateral,
  };
  const shoulder = (side: 1 | -1) =>
    hip
      .clone()
      .addScaledVector(spine, body.torso)
      .add(v3(0, 0, side * body.shoulderHalf));
  const shoulderMid = shoulder(1).add(shoulder(-1)).multiplyScalar(0.5);
  // Cheering, the head up to the road; otherwise level
  const nod = kind === 'cheer' ? 0.2 : 0.05;
  pose[BONE.head] = {
    at: shoulderMid
      .clone()
      .addScaledVector(spine, 0.075 * s)
      .add(v3(0.02 * s, 0.035 * s, 0)),
    dir: v3(Math.cos(nod), Math.sin(nod), 0),
    side: lateral.clone(),
  };
  for (const side of [1, -1] as const) {
    const hipJoint = hip.clone().add(v3(0, 0, side * body.hipHalf));
    const ankle = v3(0.02 * s, ankleY, side * body.hipHalf * 1.15);
    const ik = twoBone(
      hipJoint,
      ankle,
      body.thigh,
      body.shin,
      v3(1, 0, side * 0.1),
    );
    const names =
      side === 1
        ? (['thighL', 'shinL', 'footL'] as const)
        : (['thighR', 'shinR', 'footR'] as const);
    pose[BONE[names[0]]] = {
      at: hipJoint,
      dir: ik.joint.clone().sub(hipJoint).normalize(),
      side: ik.axis.clone(),
    };
    pose[BONE[names[1]]] = {
      at: ik.joint,
      dir: ik.end.clone().sub(ik.joint).normalize(),
      side: ik.axis.clone(),
    };
    // Toes out a little
    pose[BONE[names[2]]] = {
      at: ik.end,
      dir: v3(1, -0.05, side * 0.2).normalize(),
      side: v3(-side * 0.2, 0, 1).normalize(),
    };
  }
  const arm = body.upper + body.fore;
  for (const side of [1, -1] as const) {
    const at = shoulder(side);
    const raised = kind === 'cheer' || (kind === 'wave' && side === 1);
    let wrist: THREE.Vector3;
    let pole: THREE.Vector3;
    if (raised) {
      wrist = at
        .clone()
        .add(
          v3(0.08 * s, arm * 0.9, side * (kind === 'wave' ? 0.38 : 0.2) * s),
        );
      pole = v3(0.2, 0, side);
    } else if (kind === 'clap') {
      wrist = shoulderMid.clone().add(v3(0.3 * s, -0.12 * s, side * 0.05 * s));
      pole = v3(-0.2, -1, side * 0.8);
    } else {
      wrist = at.clone().add(v3(0.04 * s, -arm * 0.96, side * 0.07 * s));
      pole = v3(-1, 0, side * 0.3);
    }
    const ik = twoBone(at, wrist, body.upper, body.fore, pole);
    const names =
      side === 1
        ? (['upperL', 'foreL', 'handL'] as const)
        : (['upperR', 'foreR', 'handR'] as const);
    const fore = ik.end.clone().sub(ik.joint).normalize();
    pose[BONE[names[0]]] = {
      at,
      dir: ik.joint.clone().sub(at).normalize(),
      side: ik.axis.clone(),
    };
    pose[BONE[names[1]]] = { at: ik.joint, dir: fore, side: ik.axis.clone() };
    pose[BONE[names[2]]] = {
      at: ik.end,
      dir: fore.clone(),
      side: ik.axis.clone(),
    };
  }
  return pose;
}
