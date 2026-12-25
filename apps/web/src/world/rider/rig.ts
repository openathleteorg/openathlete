import * as THREE from 'three';

import { BONE, CHEST, type Pose, frame } from './anatomy';
import {
  ARMS,
  type Bind,
  type BodyMeta,
  type HeadMeta,
  type Point,
} from './people';

/**
 * The modelled skeleton, 22 bones, moved from a pose's 15 (see anatomy.ts):
 * the back bends over four, the shoulder blades follow the arms, the
 * forearm twists along its length with the hand, the neck shares the
 * head's turn. The bones are flat, all children of the rider: each is
 * placed at its joint and turned from where it is modelled.
 */

const v = (p: Point) => new THREE.Vector3(...p);
const Z = new THREE.Vector3(0, 0, 1);

/** A turn written in Blender's axes, in the riders' */
function turnOf([a, b, c]: [Point, Point, Point]) {
  // Riders' x is Blender's -y, y its z, z its x
  const m = new THREE.Matrix4().set(
    b[1], -b[2], -b[0], 0,
    -c[1], c[2], c[0], 0,
    -a[1], a[2], a[0], 0,
    0, 0, 0, 1,
  ); // prettier-ignore
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

/** One of a body's two modelled places, riding or standing */
interface Rest {
  at: Map<string, THREE.Vector3>;
  hip: THREE.Vector3;
  /** Each limb's frame there, inverted: posed frame × this = its turn */
  unturn: Map<string, THREE.Quaternion>;
  inverses: THREE.Matrix4[];
}

export class Rig {
  readonly bones: THREE.Bone[];
  readonly skeleton: THREE.Skeleton;
  /**
   * What the head wears, in the standing head's axes, from the joint under
   * the skull (the head's bone starts lower, in the neck): the eyes, the
   * hair, the helmet, the glasses
   */
  readonly skull = new THREE.Group();
  private readonly rests: Map<Bind, Rest>;
  private readonly byName = new Map<string, THREE.Bone>();
  private readonly headTurn: THREE.Quaternion;
  private bind: Bind = 'bind';

  constructor(
    private readonly meta: BodyMeta,
    private readonly head: HeadMeta,
    private readonly scale: number,
    headScale: number,
  ) {
    this.bones = meta.bones.map((name) => {
      const bone = new THREE.Bone();
      bone.name = name;
      bone.scale.setScalar(name === 'head' ? headScale : scale);
      this.byName.set(name, bone);
      return bone;
    });
    const [a, b, c] = head.turn;
    this.headTurn = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().set(...a, 0, ...b, 0, ...c, 0, 0, 0, 0, 1),
    );
    const riding = this.restOf('bind');
    this.rests = new Map([['bind', riding]]);
    this.skeleton = new THREE.Skeleton(this.bones, riding.inverses);
    this.bone('head').add(this.skull);
    this.turnSkull();
  }

  /** The modelled place it is bound from; those on foot, once stood up */
  private get rest() {
    let rest = this.rests.get(this.bind);
    if (!rest) this.rests.set(this.bind, (rest = this.restOf(this.bind)));
    return rest;
  }

  private turnSkull() {
    const riding = this.bind === 'bind';
    const { quaternion, position } = this.skull;
    quaternion.identity();
    if (riding) quaternion.copy(this.headTurn);
    position
      .copy(v(riding ? this.head.ride : this.head.joint))
      .sub(v(this.meta.joints.head[riding ? 'bind' : 'stand']));
  }

  /** How a level part (a shoe) lies on a bone as it is bound */
  level(name: string) {
    return this.rest.unturn.get(name)!.clone().invert();
  }

  bone(name: string) {
    return this.byName.get(name)!;
  }

  private restOf(bind: Bind): Rest {
    const { joints, rot, bones } = this.meta;
    const wayOf = (name: string) => {
      if (bind === 'bind') return bind;
      const arm = /^(clav|upper|fore|twist|hand)([LR])$/.exec(name);
      return arm ? ARMS[bind][arm[2] === 'L' ? 0 : 1] : 'stand';
    };
    const at = new Map(
      bones.map((name) => [name, v(joints[name][wayOf(name)])]),
    );
    const ride = (name: string) => v(joints[name].bind);
    const middle = (name: string) => {
      const way = bind === 'bind' ? bind : 'stand';
      return v(joints[`${name}L`][way])
        .add(v(joints[`${name}R`][way]))
        .multiplyScalar(0.5);
    };
    const hip = middle('thigh');
    const unturn = new Map<string, THREE.Quaternion>();
    unturn.set('spine', frame(middle('upper').sub(hip), Z).invert());
    for (const side of ['L', 'R'])
      for (const [first, second, end] of [
        ['upper', 'fore', 'hand'],
        ['thigh', 'shin', 'foot'],
      ]) {
        const a = ride(second + side).sub(ride(first + side));
        const b = ride(end + side).sub(ride(second + side));
        // The hinge, as anatomy's twoBone gives it
        const hinge = b.clone().cross(a);
        for (const [name, dir] of [
          [first, a],
          [second, b],
        ] as const) {
          const q = frame(dir, hinge);
          // Standing, the same frame turned back
          if (bind !== 'bind') q.premultiply(turnOf(rot[name + side]).invert());
          unturn.set(name + side, q.invert());
        }
        unturn.set(
          `foot${side}`,
          bind === 'bind'
            ? turnOf(rot[`foot${side}`]).invert()
            : new THREE.Quaternion(),
        );
      }
    unturn.set(
      'head',
      bind === 'bind' ? this.headTurn.clone().invert() : new THREE.Quaternion(),
    );
    const inverses = bones.map((name) => {
      const p = at.get(name)!;
      return new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z);
    });
    return { at, hip, unturn, inverses };
  }

  /** Riding or standing: which modelled place the meshes are bound from */
  use(bind: Bind) {
    if (bind === this.bind) return;
    this.bind = bind;
    this.skeleton.boneInverses = this.rest.inverses;
    this.turnSkull();
  }

  apply(pose: Pose) {
    const { at, hip, unturn } = this.rest;
    const s = this.scale;
    const spine = unturn.get('spine')!;
    const pelvisPose = pose[BONE.pelvis];
    const chestPose = pose[BONE.chest];
    const pelvis = frame(pelvisPose.dir, pelvisPose.side).multiply(spine);
    const chest = frame(chestPose.dir, chestPose.side).multiply(spine);
    const headPose = pose[BONE.head];
    const head = frame(headPose.dir, headPose.side).multiply(
      unturn.get('head')!,
    );
    const put = (name: string, p: THREE.Vector3, q: THREE.Quaternion) => {
      const bone = this.bone(name);
      bone.position.copy(p);
      bone.quaternion.copy(q);
      return bone;
    };
    /** Where a joint goes, carried by the bone before it */
    const from = (parent: string, name: string) => {
      const bone = this.bone(parent);
      return at
        .get(name)!
        .clone()
        .sub(at.get(parent)!)
        .multiplyScalar(s)
        .applyQuaternion(bone.quaternion)
        .add(bone.position);
    };
    put(
      'pelvis',
      at
        .get('pelvis')!
        .clone()
        .sub(hip)
        .multiplyScalar(s)
        .applyQuaternion(pelvis)
        .add(pelvisPose.at),
      pelvis,
    );
    put('spine1', from('pelvis', 'spine1'), pelvis.clone().slerp(chest, 0.33));
    put('spine2', from('spine1', 'spine2'), pelvis.clone().slerp(chest, 0.67));
    // The breath: how far the pose's chest is off the line of the back
    const torso = pose[BONE.upperL].at
      .clone()
      .add(pose[BONE.upperR].at)
      .multiplyScalar(0.5)
      .distanceTo(pelvisPose.at);
    const breath = chestPose.at
      .clone()
      .sub(pelvisPose.at)
      .addScaledVector(chestPose.dir, -torso * CHEST);
    const riding = this.bind === 'bind';
    if (!riding) breath.setScalar(0);
    put('chest', from('spine2', 'chest').add(breath), chest);
    const neck = chest.clone().slerp(head, 0.5);
    put('neck', from('chest', 'neck'), neck);
    put('head', from('neck', 'head'), head);

    for (const side of ['L', 'R'] as const) {
      const [upper, fore, hand, thigh, shin, foot] = (
        ['upper', 'fore', 'hand', 'thigh', 'shin', 'foot'] as const
      ).map((name) => pose[BONE[`${name}${side}`]]);
      const limb = (
        name: string,
        p: { dir: THREE.Vector3; side: THREE.Vector3 },
      ) => frame(p.dir, p.side).multiply(unturn.get(name + side)!);
      put(`thigh${side}`, thigh.at, limb('thigh', thigh));
      put(`shin${side}`, shin.at, limb('shin', shin));
      put(`foot${side}`, foot.at, limb('foot', foot));
      // On foot the arms are modelled as they are held
      if (!riding) {
        for (const name of ['clav', 'upper', 'fore', 'twist', 'hand'])
          put(name + side, from('chest', name + side), chest);
        continue;
      }
      // The collarbone reaches for the shoulder
      const root = from('chest', `clav${side}`);
      const rest = at
        .get(`upper${side}`)!
        .clone()
        .sub(at.get(`clav${side}`)!)
        .applyQuaternion(chest)
        .normalize();
      const reach = upper.at.clone().sub(root).normalize();
      put(
        `clav${side}`,
        root,
        new THREE.Quaternion().setFromUnitVectors(rest, reach).multiply(chest),
      );
      put(`upper${side}`, upper.at, limb('upper', upper));
      // The hand's turn about the forearm, spread along it
      const qFore = limb('fore', fore);
      const qHand = frame(hand.dir, hand.side);
      const d = qHand.clone().multiply(qFore.clone().invert());
      if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
      const about = d.x * fore.dir.x + d.y * fore.dir.y + d.z * fore.dir.z;
      const twist = 2 * Math.atan2(about, d.w);
      const share = (k: number) =>
        new THREE.Quaternion()
          .setFromAxisAngle(fore.dir, twist * k)
          .multiply(qFore);
      put(`fore${side}`, fore.at, share(0.2));
      put(`twist${side}`, from(`fore${side}`, `twist${side}`), share(0.65));
      put(`hand${side}`, hand.at, qHand);
    }
  }
}
