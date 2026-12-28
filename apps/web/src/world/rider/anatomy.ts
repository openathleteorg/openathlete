import * as THREE from 'three';

import { ARMS, type Arms, type Sex, type Standing, bodyMeta } from './people';
import type { BikeFit, Grip, Posture } from './spec';

/** The handlebar under its tape, m */
const BAR_RADIUS = 0.0142;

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

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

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
  sex: Sex;
  height: number;
  /** Scale of lengths from the 1.78 m reference the bodies are modelled at */
  s: number;
  thigh: number;
  shin: number;
  upper: number;
  fore: number;
  /** Hip joint centre to the shoulder line, m */
  torso: number;
  hipHalf: number;
  shoulderHalf: number;
  /** The ankle's height off the ground, barefoot */
  ankle: number;
  /** Ankle joint to the pedal spindle, in the foot's frame (forward, up) */
  ankleToSpindle: [number, number];
}

/** The lengths of a body, read off its modelled skeleton */
export function proportions(height: number, sex: Sex): Proportions {
  const s = height / 1.78;
  const { joints, balls } = bodyMeta(sex);
  const at = (name: string) => v3(...joints[name].bind);
  const between = (a: string, b: string) => at(a).distanceTo(at(b)) * s;
  const middle = (name: string) =>
    at(`${name}L`)
      .add(at(`${name}R`))
      .multiplyScalar(0.5);
  const ankle = joints.footL.stand[1] * s;
  return {
    sex,
    height,
    s,
    thigh: between('thighL', 'shinL'),
    shin: between('shinL', 'footL'),
    upper: between('upperL', 'foreL'),
    fore: between('foreL', 'handL'),
    torso: middle('thigh').distanceTo(middle('upper')) * s,
    hipHalf: at('thighL').z * s,
    shoulderHalf: at('upperL').z * s,
    ankle,
    // The cleat a touch behind the ball of the foot, the sole under it
    ankleToSpindle: [
      (balls.L.stand[0] - joints.footL.stand[0] - 0.012) * s,
      -(ankle + 0.024 * s),
    ],
  };
}

/** A bone's pose: where its joint is, and its frame (forward, side) */
export interface BonePose {
  at: THREE.Vector3;
  dir: THREE.Vector3;
  side: THREE.Vector3;
}

export type Pose = BonePose[];

/** How far up from the hips to the shoulders the chest is posed */
export const CHEST = 0.45;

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
  hoods: { grip: 'hoods', reach: 0.875, stand: 0, effort: 0.3, nod: 0 },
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

/**
 * The foot's pitch through the stroke, rad, as riders' ankles are measured:
 * near level just past the push, the toes down 28° as the pedal comes up
 * behind; more on their toes out of the saddle
 */
export const footPitch = (pedalAngle: number, stand = 0) =>
  -0.3 - 0.07 * stand + (0.2 - 0.03 * stand) * Math.cos(pedalAngle - 0.3);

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

/** The most a leg straightens, of its length: the knee keeps a bend */
const MOST_LEG = 0.985;

/** Where the hips are for a bike, seated or out of the saddle */
function hipFor(body: Proportions, fit: BikeFit, stance: Stance) {
  const { s } = body;
  // The hip joints sit above and a little ahead of the saddle's nose-to-tail
  // middle; out of the saddle, well forward and up over the cranks
  const hip = fit.saddle
    .clone()
    .add(v3(0.045 * s, 0.098 * s, 0))
    .add(v3(0.2 * s, 0.13 * s, 0).multiplyScalar(stance.stand));
  // Lower the hips if the leg would have to straighten fully at the bottom
  const reach = (h: THREE.Vector3) => {
    let worst = 0;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
      const pitch = footPitch(a, stance.stand);
      const ankle = ankleOver(body, pedalAt(fit, a, 1), pitch);
      worst = Math.max(worst, ankle.distanceTo(v3(h.x, h.y, fit.pedalOffset)));
    }
    return worst;
  };
  // Standing, the legs nearly straighten at the bottom of the stroke
  const limit = (0.965 + 0.01 * stance.stand) * (body.thigh + body.shin);
  for (let i = 0; i < 60 && reach(hip) > limit; i += 1)
    hip.add(v3(0.0035 * (1 - stance.stand), -0.01, 0).multiplyScalar(s));
  return hip;
}

/** Roughly where each wrist is on a grip, behind and above what is held */
const wristsOn = (body: Proportions, fit: BikeFit, grip: GripName) =>
  gripsOf(fit)[grip].map((g) =>
    g.centre.clone().add(v3(-0.075 * body.s, 0.03 * body.s, 0)),
  );

/**
 * The seat for these hips and wrists: the back leans as much as puts the
 * shoulders `reach` of the arms from the farther wrist
 */
function leaning(
  body: Proportions,
  hip: THREE.Vector3,
  wrists: THREE.Vector3[],
  reach: number,
): Pick<Seat, 'hip' | 'spine' | 'shoulders'> {
  const arm = (body.upper + body.fore) * reach;
  let low = 0.15;
  let high = 1.35;
  const shoulderAt = (angle: number, side: 1 | -1) =>
    hip
      .clone()
      .add(v3(Math.cos(angle) * body.torso, Math.sin(angle) * body.torso, 0))
      .setZ(side * body.shoulderHalf);
  for (let i = 0; i < 20; i += 1) {
    const mid = (low + high) / 2;
    const d = Math.max(
      shoulderAt(mid, 1).distanceTo(wrists[0]),
      shoulderAt(mid, -1).distanceTo(wrists[1]),
    );
    // Raising the torso moves the shoulders away from the bars
    if (d > arm) high = mid;
    else low = mid;
  }
  const lean = (low + high) / 2;
  return {
    hip,
    spine: v3(Math.cos(lean), Math.sin(lean), 0),
    shoulders: [shoulderAt(lean, 1), shoulderAt(lean, -1)],
  };
}

/** Where the rider sits for a bike: hips, lean, shoulders, hands */
export const seat = (
  body: Proportions,
  fit: BikeFit,
  stance: Stance = STANCES.hoods,
): Seat => ({
  ...leaning(
    body,
    hipFor(body, fit, stance),
    wristsOn(body, fit, stance.grip),
    stance.reach,
  ),
  grip: stance.grip,
  stand: stance.stand,
});

/** Slow off, slow on: how a hand or the hips go from one place to another */
export const glide = (t: number) => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * u * (10 - 15 * u + 6 * u * u);
};

/**
 * The seat part-way between two: the hips `x` of the way along and `y` of
 * the way up, the shoulders wherever hips and hands put them
 */
export function between(
  body: Proportions,
  fit: BikeFit,
  [a, b]: [Seat, Seat],
  way: { x: number; y: number; stand: number; reach: number },
  moves: [HandMove, HandMove],
): Seat {
  const l = THREE.MathUtils.lerp;
  const on = [wristsOn(body, fit, a.grip), wristsOn(body, fit, b.grip)];
  return {
    ...leaning(
      body,
      v3(l(a.hip.x, b.hip.x, way.x), l(a.hip.y, b.hip.y, way.y), 0),
      moves.map((m, i) => on[0][i].clone().lerp(on[1][i], glide(m.t))),
      way.reach,
    ),
    grip: b.grip,
    stand: l(a.stand, b.stand, way.stand),
  };
}

/** Small motions layered on the pose (see motion.ts) */
export interface Life {
  /**
   * The bike tipped under the rider, rad (+ to the left), about where its
   * wheels touch the road. The pose is in the bike's own frame: the body,
   * which stays up, is turned back in it
   */
  lean: number;
  /** The pelvis tipped side to side, rad (+ the left hip down) */
  rock: number;
  /** The torso leaning side to side from the hips, rad (+ to the left) */
  roll: number;
  /** The shoulders turned about the spine, rad (+ the left one forward) */
  twist: number;
  /** Chest rise with the breath, m */
  breath: number;
  /** Head turn, rad */
  look: number;
  /** Extra lean forward with the effort, rad */
  dig: number;
  /** The hips rising, shifting to the left, moving forward, m */
  bob: number;
  sway: number;
  surge: number;
  /** The shoulders drawn forward and back as the arms pull, m */
  pull: number;
  /** The head nodding, rad (+ up) */
  nod: number;
  /** The foot's pitch for its pedal's angle, rad */
  foot: (pedalAngle: number) => number;
}

export const STILL: Life = {
  lean: 0,
  rock: 0,
  roll: 0,
  twist: 0,
  breath: 0,
  look: 0,
  dig: 0,
  bob: 0,
  sway: 0,
  surge: 0,
  pull: 0,
  nod: 0,
  foot: footPitch,
};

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

/** A hand's pose: its wrist, and its turn from where it is modelled */
export interface HandPose {
  at: THREE.Vector3;
  turn: THREE.Quaternion;
}

/** How a hand sits on a grip: rolled round the bar, turned along it */
export interface HandFit {
  roll: number;
  yaw: number;
}

/** A frame by its up and its left: x forward, y up, z left */
function upright(up: THREE.Vector3, left: THREE.Vector3) {
  const z = left.clone().normalize();
  const y = up.clone().addScaledVector(z, -up.dot(z)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z),
  );
}

/**
 * A hand as it is modelled, closed on a hood or on the bar: the frame of
 * what it holds, inverted, where its middle is from the wrist, and which
 * way the forearm comes in, the wrist at ease
 */
function handAtRest(sex: Sex, side: 1 | -1, holds: 'hood' | 'bar') {
  const { hands, joints } = bodyMeta(sex);
  const name = side === 1 ? 'L' : 'R';
  const hand = hands[name];
  return {
    unturn: (holds === 'hood'
      ? upright(v3(-0.2, 1, 0), v3(0, 0, 1))
      : upright(v3(...hand.back), v3(...hand.line).multiplyScalar(-side))
    ).invert(),
    middle: v3(...hand[holds]),
    forearm: v3(...joints[`fore${name}`].bind)
      .sub(v3(...joints[`hand${name}`].bind))
      .normalize(),
  };
}

/**
 * A hand on a grip: its fingers round the bar, the knuckles along it,
 * rolled round it and turned a little along it so the forearm comes into
 * the wrist as straight as it can from the shoulder, as a rider's wrist
 * settles. `last` is the last frame's fit: a wrist eases into the next
 */
function handOn(
  body: Proportions,
  grip: Grip,
  side: 1 | -1,
  shoulder: THREE.Vector3,
  pole: THREE.Vector3,
  holds: 'hood' | 'bar',
  last?: HandFit,
): { pose: HandPose; fit: HandFit } {
  // Across the knuckles: along the bar, pointing left on the hoods and the
  // tops; on the drops, the thumb forward
  const a = grip.axis.clone().normalize();
  const z0 =
    Math.abs(a.z) > 0.7
      ? a.clone().multiplyScalar(Math.sign(a.z))
      : a.clone().multiplyScalar(side);
  const natural = upright(grip.back, z0);
  const rest = handAtRest(body.sex, side, holds);
  const reach = body.upper + body.fore;
  const place = (f: HandFit) => {
    const turn = natural
      .clone()
      .multiply(
        new THREE.Quaternion().setFromEuler(
          new THREE.Euler(0, f.yaw, f.roll, 'ZYX'),
        ),
      )
      .multiply(rest.unturn);
    const at = grip.centre
      .clone()
      .sub(rest.middle.clone().multiplyScalar(body.s).applyQuaternion(turn))
      .addScaledVector(grip.back, holds === 'bar' ? -0.008 : 0);
    return { at, turn };
  };
  // A hood is a post: the hand turns little on it. A bar is round
  const [mostRoll, mostYaw] = holds === 'hood' ? [0.4, 0.3] : [1.2, 0.5];
  const cost = (f: HandFit) => {
    const { at, turn } = place(f);
    const d = at.distanceTo(shoulder);
    let e = d > reach * 0.995 ? (d - reach * 0.995) * 200 : 0;
    const ik = twoBone(shoulder, at, body.upper, body.fore, pole);
    const up = ik.joint.sub(at).normalize();
    e += 1 - up.dot(rest.forearm.clone().applyQuaternion(turn));
    // The back of the hand where it naturally faces, the turn small
    e += 0.12 * f.roll * f.roll + 0.3 * f.yaw * f.yaw;
    return e;
  };
  let best = last ? { ...last } : { roll: 0, yaw: 0 };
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
          roll: Math.max(-mostRoll, Math.min(mostRoll, best.roll + dr)),
          yaw: Math.max(-mostYaw, Math.min(mostYaw, best.yaw + dy)),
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
  // Wherever the best is, a part of the way there: a hand holding a bar that
  // swings does not twitch
  if (last)
    best = {
      roll: THREE.MathUtils.lerp(last.roll, best.roll, 0.15),
      yaw: THREE.MathUtils.lerp(last.yaw, best.yaw, 0.15),
    };
  return { pose: place(best), fit: best };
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

/** The whole pose for a crank angle */
export function solve(
  body: Proportions,
  fit: BikeFit,
  place: Seat,
  crank: number,
  life: Life = STILL,
  hands?: { moves: [HandMove, HandMove]; memory: HandMemory },
): Pose {
  const { s } = body;
  const lateral = v3(0, 0, 1);
  const about = (axis: THREE.Vector3, angle: number) =>
    new THREE.Quaternion().setFromAxisAngle(axis, angle);
  const ahead = v3(1, 0, 0);
  // The bike goes over under the body, which nearly keeps its place
  const upright = about(ahead, -life.lean * 0.9);
  const pelvisSide = lateral
    .clone()
    .applyQuaternion(about(ahead, life.rock).premultiply(upright));
  const hip = place.hip
    .clone()
    .add(v3(life.surge, life.bob, life.sway))
    .applyQuaternion(upright);
  const legs = ([1, -1] as const).map((side) => {
    const angle = crank + (side === 1 ? Math.PI : 0);
    const pitch = life.foot(angle);
    return {
      side,
      angle,
      pitch,
      ankle: ankleOver(body, pedalAt(fit, angle, side), pitch),
    };
  });
  const hipJointOf = (side: 1 | -1) =>
    hip.clone().addScaledVector(pelvisSide, side * body.hipHalf);
  // Never off a pedal: the hips come down to what the longer leg reaches
  for (let i = 0; i < 2; i += 1)
    for (const { side, ankle } of legs)
      hip.y -= Math.max(
        0,
        hipJointOf(side).distanceTo(ankle) -
          MOST_LEG * (body.thigh + body.shin),
      );
  // The torso over them: leaning with the effort, side to side and turned
  // with the arms' pull
  const dig = about(lateral, -life.dig);
  const spine = place.spine.clone().applyQuaternion(dig);
  const roll = about(ahead, life.roll)
    .premultiply(upright)
    .multiply(about(spine, life.twist));
  spine.applyQuaternion(roll);
  const chestSide = lateral.clone().applyQuaternion(roll);
  const chestAt = hip.clone().addScaledVector(spine, body.torso * CHEST);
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
        .add(v3(life.pull * (i === 0 ? 1 : -1), 0, 0))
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
    .addScaledVector(spine, (0.06 + 0.03 * low) * s)
    .add(v3((0.035 + 0.015 * low) * s, (0.038 - 0.018 * low) * s, 0));
  const nod = life.nod;
  const lookDir = v3(
    Math.cos(life.look) * Math.cos(nod),
    Math.sin(nod),
    -Math.sin(life.look) * Math.cos(nod),
  );
  // The eyes stay on the road: the head is level whatever the bike does,
  // and rides out half of the hips' rise and fall
  const level = about(ahead, -life.lean);
  neckTop.y -= life.bob * 0.5;
  pose[BONE.head] = {
    at: neckTop,
    dir: lookDir.applyQuaternion(level),
    side: v3(Math.sin(life.look), 0, Math.cos(life.look)).applyQuaternion(
      level,
    ),
  };

  // Legs: hip to ankle by IK, the foot pitched for the stroke
  for (const { side, angle, pitch, ankle } of legs) {
    const hipJoint = hipJointOf(side);
    // Knees forward and a touch out, never knocking the top tube: closest
    // to it pushing down, furthest coming back up
    const pole = v3(1, 0.25, side * (0.12 - 0.06 * Math.cos(angle + 0.4)));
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
    // Back and down: never along the arm, whichever way it reaches, or the
    // elbow would flip. (Out of the saddle they go out, to throw the bike
    // about)
    const pole = v3(-0.6, -0.5, side * (0.12 + 0.22 * place.stand));
    const move = hands?.moves[i] ?? { from: place.grip, to: place.grip, t: 1 };
    const on = (name: GripName) => {
      const key = `${i}|${name}`;
      const { pose: held, fit: settled } = handOn(
        body,
        grips[name][i],
        side,
        shoulder,
        pole,
        name === 'hoods' ? 'hood' : 'bar',
        memory.get(key),
      );
      memory.set(key, settled);
      return held;
    };
    let hand: HandPose;
    if (move.from === move.to || move.t >= 1) hand = on(move.to);
    else if (move.t <= 0) hand = on(move.from);
    else {
      // Off one grip and onto the other, the hand turning on the way: over
      // the bar, or round its outside to and from the drops
      const a = on(move.from);
      const b = on(move.to);
      const e = glide(move.t);
      const low = move.from === 'drops' || move.to === 'drops';
      const lift = (low ? v3(0, 0.3, side) : v3(-0.35, 1, 0))
        .normalize()
        .multiplyScalar((low ? 0.1 : 0.035) * s * Math.sin(Math.PI * e));
      hand = {
        at: a.at.clone().lerp(b.at, e).add(lift),
        turn: a.turn.clone().slerp(b.turn, e),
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
    pose[BONE[names[2]]] = {
      at: ik.end,
      dir: v3(1, 0, 0).applyQuaternion(hand.turn),
      side: v3(0, 0, 1).applyQuaternion(hand.turn),
    };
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

/**
 * A pose on foot, off the bike, for the fans and the villagers: standing
 * on y = 0, facing +x, as the riders face. The arms are modelled each way
 * they are held (see people's ARMS), the shoulder rising with a raised
 * one: here they only follow the chest
 */
export function standing(body: Proportions, kind: Standing): Pose {
  const { s } = body;
  const { joints } = bodyMeta(body.sex);
  const lateral = v3(0, 0, 1);
  const ankleY = body.ankle;
  // The legs a touch bent, the weight back on the heels
  const hip = v3(-0.01 * s, ankleY + 0.985 * (body.thigh + body.shin), 0);
  // Its joints stand where they are modelled, from the hips
  const rest = v3(...joints.thighL.stand).setZ(0);
  const at = (name: string, way: 'stand' | Arms = 'stand') =>
    v3(...joints[name][way])
      .sub(rest)
      .multiplyScalar(s)
      .add(hip);
  const spine = at('upperL').setZ(0).sub(hip).normalize();
  const pose: Pose = [];
  pose[BONE.pelvis] = { at: hip.clone(), dir: spine.clone(), side: lateral };
  pose[BONE.chest] = { at: at('chest'), dir: spine.clone(), side: lateral };
  // Cheering, the head up to the road; otherwise level
  const nod = kind === 'cheer' ? 0.12 : 0.03;
  pose[BONE.head] = {
    at: at('head'),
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
  for (const [i, side] of (['L', 'R'] as const).entries()) {
    const chain = (['upper', 'fore', 'hand'] as const).map((name) =>
      at(name + side, ARMS[kind][i]),
    );
    const [shoulder, elbow, wrist] = chain;
    const dirs = [elbow.clone().sub(shoulder), wrist.clone().sub(elbow)];
    for (const [k, name] of (['upper', 'fore', 'hand'] as const).entries())
      pose[BONE[`${name}${side}`]] = {
        at: chain[k],
        dir: dirs[Math.min(k, 1)].clone().normalize(),
        side: lateral.clone(),
      };
  }
  return pose;
}
