import * as THREE from 'three';

import { buildBike } from '../rider/bike';
import type { Detail } from '../rider/detail';
import { type RiderLook, bikeSpecOf, riderSpecOf } from '../rider/look';
import { buildRider } from '../rider/rider';
import type { BikeModel, Posture, RiderModel } from '../rider/spec';

/** The least time spent in a posture before changing, s */
const HOLD_S = 2.5;

/**
 * How a rider sits for the situation, as a real one would:
 * - steep climbs (over 8 %) at a grinding cadence: out of the saddle;
 * - steady climbs (over 4 %): sitting up, hands on the tops;
 * - descending fast, or freewheeling down: tucked low on the drops;
 * - flat out on the flat (high cadence, fast): sprinting on the drops;
 * - fast on the flat: on the drops, aero;
 * - otherwise: on the hoods.
 * Each threshold is a little lower to stay in a posture than to enter it
 */
export function postureFor(
  cadenceRpm: number,
  speedMs: number,
  grade: number,
  current: Posture,
): Posture {
  const kmh = speedMs * 3.6;
  const stay = (posture: Posture, enter: number, keep: number) =>
    current === posture ? keep : enter;
  if (kmh < 2) return 'hoods';
  if (grade > stay('climb', 0.08, 0.065) && cadenceRpm > 0 && cadenceRpm < 82)
    return 'climb';
  if (grade > stay('tops', 0.04, 0.03) && cadenceRpm > 0) return 'tops';
  if (
    grade < -stay('aero', 0.03, 0.02) &&
    (cadenceRpm < 20 || kmh > stay('aero', 45, 40))
  )
    return 'aero';
  if (
    cadenceRpm > stay('sprint', 108, 100) &&
    kmh > stay('sprint', 42, 38) &&
    Math.abs(grade) < 0.03
  )
    return 'sprint';
  if (kmh > stay('aero', 38, 34) && grade < 0.02) return 'aero';
  return 'hoods';
}

/**
 * The player's rider on their bike, as the world draws them: built from
 * their look, standing on y = 0, the bike's length along +x and centred
 * between its axles, as the island places riders. The cranks turn at the
 * cadence, the wheels at the speed; the rider climbs out of the saddle on
 * steep grades and sits back down when they ease.
 */
export class WorldRider {
  readonly object = new THREE.Group();
  private rider: RiderModel | null = null;
  private bike: BikeModel | null = null;
  private look: RiderLook | null = null;
  /**
   * The rider and the bike built at each detail used so far, for this
   * look: switching back (the hub, then a ride, then the hub) is instant
   */
  private readonly built = new Map<
    Detail,
    { rider: RiderModel | null; bike: BikeModel }
  >();
  private crank = 0;
  private wheel = 0;
  private wheelRadius = 0.34;
  private posture: Posture = 'hoods';
  /** Seconds in the current posture */
  private held = 0;

  constructor(
    look: RiderLook,
    private detail: Detail = 'high',
    /**
     * Each mesh as it is built, for the stage to make its own: the island
     * puts them in its air and under its own shadows
     */
    private readonly finish?: (mesh: THREE.Mesh) => void,
  ) {
    this.object.name = 'world-rider';
    this.setLook(look);
  }

  /**
   * Draws the rider at another detail: high where it is looked at (the
   * hub's turn round it), the game's while riding. Built the first time,
   * kept after
   */
  setDetail(detail: Detail) {
    if (detail === this.detail) return;
    this.detail = detail;
    this.show();
  }

  /**
   * Dresses the rider: rebuilt at the current detail (its meshes are
   * cached, so only what changed is made again), the other details
   * dropped; the bike kept and repainted when only its colour changes
   */
  setLook(look: RiderLook) {
    const previous = this.look;
    // The same look again (the page sets it as the world starts): nothing to do
    if (previous && JSON.stringify(previous) === JSON.stringify(look)) return;
    this.look = look;
    const bikeSame =
      previous !== null &&
      JSON.stringify({ ...bikeSpecOf(previous), frameColour: 0 }) ===
        JSON.stringify({ ...bikeSpecOf(look), frameColour: 0 });
    // The riders all go (one is rebuilt for the detail shown, the others
    // when next shown); the bikes stay, repainted, unless they changed
    for (const [detail, made] of this.built) {
      if (made.rider) {
        made.rider.dispose();
        this.object.remove(made.rider.object);
        made.rider = null;
      }
      if (bikeSame) made.bike.setFrameColour(look.bike);
      else {
        made.bike.dispose();
        this.object.remove(made.bike.object);
        this.built.delete(detail);
      }
    }
    this.show();
  }

  private makeRider(bike: BikeModel) {
    const rider = buildRider(riderSpecOf(this.look!), this.detail);
    this.place(rider.object, bike);
    rider.object.traverse((child) => {
      child.castShadow = true;
      child.receiveShadow = true;
      if (child instanceof THREE.Mesh) this.finish?.(child);
    });
    rider.mount(bike.fit);
    rider.setPosture(this.posture, true);
    return rider;
  }

  /** The current detail's rider and bike in the scene, built if need be */
  private show() {
    let made = this.built.get(this.detail);
    if (!made) {
      const bike = buildBike(bikeSpecOf(this.look!), this.detail);
      this.place(bike.object, bike);
      bike.object.traverse((child) => {
        child.castShadow = true;
        child.receiveShadow = true;
        if (child instanceof THREE.Mesh) this.finish?.(child);
      });
      made = { bike, rider: null };
      this.built.set(this.detail, made);
    }
    made.rider ??= this.makeRider(made.bike);
    for (const other of this.built.values()) {
      this.object.remove(other.bike.object);
      if (other.rider) this.object.remove(other.rider.object);
    }
    this.object.add(made.bike.object, made.rider.object);
    this.bike = made.bike;
    this.rider = made.rider;
    this.rider.setPosture(this.posture, true);
    this.wheelRadius = made.bike.fit.wheelRadius;
    this.update(0, 0, 0, 0);
  }

  /**
   * Goes on where another rider was: the cranks, the wheels and the
   * posture. For a rider dressed anew and swapped in for the one shown
   */
  takeOver(from: WorldRider) {
    this.crank = from.crank;
    this.wheel = from.wheel;
    this.posture = from.posture;
    this.held = from.held;
    this.rider?.setPosture(this.posture, true);
    this.update(0, 0, 0, 0);
  }

  /** The bike is built with its rear axle at x = 0: centred between them */
  private place(child: THREE.Object3D, bike: BikeModel) {
    const front = bike.object.getObjectByName('front-wheel');
    child.position.x = -(front?.position.x ?? 1) / 2;
  }

  /** The bike drawn now, to copy for the other riders (see cloneBike) */
  get bikeModel(): BikeModel | null {
    return this.bike;
  }

  /** The look worn now */
  get currentLook(): RiderLook | null {
    return this.look;
  }

  /** A frame: the cranks at the cadence, the wheels at the speed */
  update(dtS: number, cadenceRpm: number, speedMs: number, grade: number) {
    if (!this.rider || !this.bike) return;
    // The posture the situation calls for, held a while before another
    // one is taken: no flicking between two at a threshold
    this.held += dtS;
    const next = postureFor(cadenceRpm, speedMs, grade, this.posture);
    if (next !== this.posture && this.held > HOLD_S) {
      this.posture = next;
      this.held = 0;
      this.rider.setPosture(next);
    }
    this.crank += (cadenceRpm / 60) * Math.PI * 2 * dtS;
    this.wheel += (speedMs / this.wheelRadius) * dtS;
    // Harder as the cadence and the grade rise
    const effort = Math.min(
      1,
      Math.max(0.15, (cadenceRpm - 60) / 60 + grade * 4),
    );
    this.rider.pose(this.crank, dtS, effort);
    this.bike.setCrank(this.crank, this.rider.pedalPitch(this.crank));
    this.bike.setWheels(this.wheel);
  }

  dispose() {
    for (const made of this.built.values()) {
      made.rider?.dispose();
      made.bike.dispose();
    }
    this.built.clear();
  }
}
