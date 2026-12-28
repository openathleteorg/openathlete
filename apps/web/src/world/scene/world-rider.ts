import * as THREE from 'three';

import { buildBike } from '../rider/bike';
import type { Detail } from '../rider/detail';
import { type RiderLook, bikeSpecOf, riderSpecOf } from '../rider/look';
import { buildRider } from '../rider/rider';
import type { BikeModel, RiderModel } from '../rider/spec';
import { Pedalling } from './pedalling';

/** The hair may come after the rider is built (see RiderModel.ready) */
export const finishHair = (
  rider: RiderModel,
  finish: (mesh: THREE.Mesh) => void,
) =>
  void rider.ready.then(() => {
    const hair = rider.object.getObjectByName('hair');
    if (hair instanceof THREE.Mesh) finish(hair);
  });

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
  private readonly pedalling = new Pedalling();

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
    if (this.finish) finishHair(rider, this.finish);
    rider.mount(bike.fit);
    rider.setPosture(this.pedalling.posture, true);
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
    this.rider.setPosture(this.pedalling.posture, true);
    this.update(0, 0, 0, 0);
  }

  /**
   * Goes on where another rider was: the cranks, the wheels and the
   * posture. For a rider dressed anew and swapped in for the one shown
   */
  takeOver(from: WorldRider) {
    this.pedalling.takeOver(from.pedalling);
    this.rider?.setPosture(this.pedalling.posture, true);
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
    this.pedalling.ride(this.rider, this.bike, dtS, cadenceRpm, speedMs, grade);
  }

  dispose() {
    for (const made of this.built.values()) {
      made.rider?.dispose();
      made.bike.dispose();
    }
    this.built.clear();
  }
}
