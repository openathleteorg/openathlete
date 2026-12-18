import * as THREE from 'three';

import { PALETTE } from './palette';

/**
 * A generic low-poly rider on a road bike, built forward along +x with the
 * ground at y = 0. Proportions of an average road bike (wheel radius
 * 0.34 m, wheelbase 1 m, 172.5 mm cranks) and rider; the legs follow the
 * crank angle, so the pedalling matches the cadence.
 */
const WHEEL_RADIUS = 0.34;
const WHEELBASE = 1.0;
const BOTTOM_BRACKET = new THREE.Vector2(0.02, 0.27);
const CRANK = 0.1725;
const HIP = new THREE.Vector2(-0.2, 0.98);
const THIGH = 0.44;
const SHIN = 0.46;

/** Flat-shaded, lit like the rest of the world */
function lambert(hex: number) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHex(hex, THREE.SRGBColorSpace),
    flatShading: true,
    roughness: 0.7,
    metalness: 0,
  });
}

function limb(length: number, radius: number, material: THREE.Material) {
  // Hangs down from its pivot (the group's origin), along -y
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius * 0.85, length, 6),
    material,
  );
  mesh.position.y = -length / 2;
  group.add(mesh);
  return group;
}

interface Leg {
  thigh: THREE.Group;
  shin: THREE.Group;
  phase: number;
}

export class RiderModel {
  readonly object = new THREE.Group();
  private readonly legs: Leg[] = [];
  private readonly wheels: THREE.Mesh[] = [];
  private readonly crankArm = new THREE.Group();
  private crankAngle = 0;
  private readonly shirt: THREE.MeshStandardMaterial;

  setJersey(color: number) {
    this.shirt.color.setHex(color, THREE.SRGBColorSpace);
  }

  constructor(jersey: number = PALETTE.jersey) {
    const bike = lambert(PALETTE.bike);
    const tyre = lambert(PALETTE.tyre);
    const skin = lambert(PALETTE.skin);
    const shirt = lambert(jersey);
    this.shirt = shirt;
    const shorts = lambert(PALETTE.shorts);

    for (const x of [-WHEELBASE / 2, WHEELBASE / 2]) {
      const wheel = new THREE.Mesh(
        new THREE.TorusGeometry(WHEEL_RADIUS - 0.02, 0.022, 4, 24),
        tyre,
      );
      // A deep carbon rim inside the tyre
      const rim = new THREE.Mesh(
        new THREE.RingGeometry(WHEEL_RADIUS - 0.09, WHEEL_RADIUS - 0.035, 24),
        new THREE.MeshStandardMaterial({
          color: 0x1b1d26,
          roughness: 0.5,
          side: THREE.DoubleSide,
        }),
      );
      wheel.add(rim);
      wheel.position.set(x, WHEEL_RADIUS, 0);
      this.wheels.push(wheel);
      this.object.add(wheel);
    }
    const tube = (from: THREE.Vector2, to: THREE.Vector2, r = 0.02) => {
      const length = from.distanceTo(to);
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, length, 5),
        bike,
      );
      mesh.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, 0);
      mesh.rotation.z = Math.atan2(to.y - from.y, to.x - from.x) - Math.PI / 2;
      this.object.add(mesh);
    };
    const rear = new THREE.Vector2(-WHEELBASE / 2, WHEEL_RADIUS);
    const front = new THREE.Vector2(WHEELBASE / 2, WHEEL_RADIUS);
    const seat = new THREE.Vector2(-0.17, 0.88);
    const head = new THREE.Vector2(0.38, 0.85);
    tube(rear, BOTTOM_BRACKET);
    tube(rear, seat);
    tube(BOTTOM_BRACKET, seat, 0.025);
    tube(BOTTOM_BRACKET, head, 0.028);
    tube(seat, head, 0.024);
    tube(head, front, 0.02);
    tube(head, new THREE.Vector2(0.45, 0.96), 0.02);
    // Bars, saddle
    const bars = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.42, 5),
      bike,
    );
    bars.rotation.x = Math.PI / 2;
    bars.position.set(0.47, 0.97, 0);
    const saddle = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.04, 0.12),
      bike,
    );
    saddle.position.set(-0.2, 0.92, 0);
    this.object.add(bars, saddle);

    // Upper body: a rounded back leaning to the hoods, shoulders wider than
    // the hips, as a rider looks from behind
    const torso = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.15, 0.36, 3, 8),
      shirt,
    );
    torso.scale.set(1, 1, 1.25);
    torso.position.set(0.1, 1.17, 0);
    torso.rotation.z = -1.0;
    const pelvis = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.15, 1),
      shorts,
    );
    pelvis.scale.set(1.1, 0.85, 1.15);
    pelvis.position.set(-0.17, 0.99, 0);
    const neck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.06, 0.12, 6),
      skin,
    );
    neck.position.set(0.36, 1.33, 0);
    neck.rotation.z = -0.9;
    const headMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.105, 1),
      skin,
    );
    headMesh.position.set(0.44, 1.38, 0);
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.135, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      lambert(PALETTE.helmet),
    );
    helmet.scale.set(1.25, 1, 1);
    helmet.position.set(0.42, 1.41, 0);
    helmet.rotation.z = -0.3;
    const glasses = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.04, 0.2),
      lambert(0x15182a),
    );
    glasses.position.set(0.535, 1.39, 0);
    this.object.add(torso, pelvis, neck, headMesh, helmet, glasses);
    // Arms: shoulder to elbow to the hoods, slightly bent
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Vector3(0.3, 1.31, side * 0.17);
      const elbow = new THREE.Vector3(0.42, 1.1, side * 0.2);
      const hand = new THREE.Vector3(0.5, 0.98, side * 0.2);
      for (const [a, b, radius, material] of [
        [shoulder, elbow, 0.045, shirt],
        [elbow, hand, 0.035, skin],
      ] as const) {
        const length = a.distanceTo(b);
        const segment = new THREE.Mesh(
          new THREE.CylinderGeometry(radius, radius * 0.9, length, 6),
          material,
        );
        segment.position.copy(a).add(b).multiplyScalar(0.5);
        segment.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          b.clone().sub(a).normalize(),
        );
        this.object.add(segment);
      }
    }

    // Legs: thigh from the hip, shin from the knee, 180° apart
    for (const [side, phase] of [
      [1, 0],
      [-1, Math.PI],
    ] as const) {
      const thigh = limb(THIGH, 0.065, shorts);
      thigh.position.set(HIP.x, HIP.y, side * 0.1);
      const shin = limb(SHIN, 0.048, skin);
      shin.position.y = -THIGH;
      // White socks and a shoe on the pedal, at the shin's end
      const sock = new THREE.Mesh(
        new THREE.CylinderGeometry(0.047, 0.045, 0.1, 6),
        lambert(0xf4f4f0),
      );
      sock.position.y = -SHIN + 0.08;
      const shoe = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.07, 0.09),
        lambert(0x1c1f2e),
      );
      shoe.position.set(0.05, -SHIN, 0);
      shin.add(sock, shoe);
      // The shin hangs from the knee, at the thigh's end
      thigh.add(shin);
      this.object.add(thigh);
      this.legs.push({ thigh, shin, phase });
    }
    this.crankArm.position.set(BOTTOM_BRACKET.x, BOTTOM_BRACKET.y, 0);
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, CRANK * 2, 0.02),
      bike,
    );
    this.crankArm.add(arm);
    this.object.add(this.crankArm);
    this.pose();
  }

  /** Turns the cranks at the cadence and the wheels at the speed */
  update(dtS: number, cadenceRpm: number, speedMs: number) {
    this.crankAngle -= (cadenceRpm / 60) * Math.PI * 2 * dtS;
    for (const wheel of this.wheels)
      wheel.rotation.z -= (speedMs / WHEEL_RADIUS) * dtS;
    this.pose();
  }

  /**
   * Two-bone inverse kinematics in the bike's plane: the foot on the pedal,
   * the knee where the thigh and shin lengths meet (law of cosines), in
   * front of the hip-foot line.
   */
  private pose() {
    this.crankArm.rotation.z = this.crankAngle;
    for (const leg of this.legs) {
      const angle = this.crankAngle + leg.phase;
      const foot = new THREE.Vector2(
        BOTTOM_BRACKET.x + Math.sin(angle) * CRANK,
        BOTTOM_BRACKET.y + Math.cos(angle) * CRANK,
      );
      const toFoot = foot.clone().sub(HIP);
      const reach = Math.min(THIGH + SHIN - 1e-3, toFoot.length());
      const direction = Math.atan2(toFoot.y, toFoot.x);
      const hipAngle = Math.acos(
        (THIGH ** 2 + reach ** 2 - SHIN ** 2) / (2 * THIGH * reach),
      );
      // Knee forward: rotate the hip-foot direction up by hipAngle
      const thighDirection = direction + hipAngle;
      const knee = new THREE.Vector2(
        HIP.x + Math.cos(thighDirection) * THIGH,
        HIP.y + Math.sin(thighDirection) * THIGH,
      );
      // Limbs hang along -y: rotation from straight down to the direction
      leg.thigh.rotation.z = thighDirection + Math.PI / 2;
      const shinDirection = Math.atan2(foot.y - knee.y, foot.x - knee.x);
      leg.shin.rotation.z = shinDirection - thighDirection;
    }
  }
}
