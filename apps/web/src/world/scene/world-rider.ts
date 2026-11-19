import * as THREE from 'three';

import { buildBike } from '../rider/bike';
import type { Detail } from '../rider/detail';
import { type RiderLook, bikeSpecOf, riderSpecOf } from '../rider/look';
import { buildRider } from '../rider/rider';
import type { BikeModel, Posture, RiderModel } from '../rider/spec';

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
  private crank = 0;
  private wheel = 0;
  private wheelRadius = 0.34;
  private posture: Posture = 'hoods';

  constructor(
    look: RiderLook,
    private readonly detail: Detail = 'high',
  ) {
    this.object.name = 'world-rider';
    this.setLook(look);
  }

  /**
   * Dresses the rider: the rider is rebuilt (its meshes are cached, so
   * only what changed is made again); the bike only when its own spec
   * changes, a new colour repainting it in place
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
    if (this.bike && bikeSame) this.bike.setFrameColour(look.bike);
    else {
      this.bike?.dispose();
      if (this.bike) this.object.remove(this.bike.object);
      this.bike = buildBike(bikeSpecOf(look), this.detail);
      this.wheelRadius = this.bike.fit.wheelRadius;
      this.place(this.bike.object);
      this.object.add(this.bike.object);
    }
    if (this.rider) {
      this.object.remove(this.rider.object);
      this.rider.dispose();
    }
    this.rider = buildRider(riderSpecOf(look), this.detail);
    this.rider.mount(this.bike!.fit);
    this.rider.setPosture(this.posture, true);
    this.place(this.rider.object);
    this.object.add(this.rider.object);
    this.object.traverse((child) => {
      child.castShadow = true;
      child.receiveShadow = true;
    });
    this.update(0, 0, 0, 0);
  }

  /** The bike is built with its rear axle at x = 0: centred between them */
  private place(child: THREE.Object3D) {
    const front = this.bike?.object.getObjectByName('front-wheel');
    child.position.x = -(front?.position.x ?? 1) / 2;
  }

  /** A frame: the cranks at the cadence, the wheels at the speed */
  update(dtS: number, cadenceRpm: number, speedMs: number, grade: number) {
    if (!this.rider || !this.bike) return;
    // Out of the saddle up the steep pitches, back down as they ease
    const next: Posture =
      this.posture === 'climb'
        ? grade > 0.05 && cadenceRpm > 0
          ? 'climb'
          : 'hoods'
        : grade > 0.075 && cadenceRpm > 0
          ? 'climb'
          : 'hoods';
    if (next !== this.posture) {
      this.posture = next;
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
    this.rider?.dispose();
    this.bike?.dispose();
  }
}
