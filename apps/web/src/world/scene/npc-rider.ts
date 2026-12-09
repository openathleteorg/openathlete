import * as THREE from 'three';

import { cloneBike } from '../rider/bike';
import { type RiderLook, riderSpecOf } from '../rider/look';
import { buildRider } from '../rider/rider';
import type { BikeModel, Posture, RiderModel } from '../rider/spec';
import { postureFor } from './world-rider';

/** The least time spent in a posture before changing, s */
const HOLD_S = 3;

/**
 * Another rider on the road, drawn as light as the player's rider in a
 * ride. Their bike is a copy of the player's in another colour and their
 * body is the player's own build (the rider's meshes are cached by shape,
 * so only the colours are new): made in a millisecond, not a second, and
 * as many as the road needs. From behind and at a distance, the jersey,
 * the helmet, the bike, the skin and the hair are what tell riders apart.
 */
export class NpcRider {
  readonly object = new THREE.Group();
  private readonly rider: RiderModel;
  private readonly bike: BikeModel;
  private crank: number;
  private wheel = 0;
  private posture: Posture = 'hoods';
  private held = 0;

  constructor(
    look: RiderLook,
    source: BikeModel,
    phase: number,
    /** Each mesh as it is built (see WorldRider) */
    finish?: (mesh: THREE.Mesh) => void,
  ) {
    this.bike = cloneBike(source, look.bike);
    this.rider = buildRider(riderSpecOf(look), 'game');
    // Centred between the axles, as the player's (see WorldRider.place)
    const front = this.bike.object.getObjectByName('front-wheel');
    const shift = -(front?.position.x ?? 1) / 2;
    this.bike.object.position.x = shift;
    this.rider.object.position.x = shift;
    this.rider.mount(this.bike.fit);
    this.rider.setPosture(this.posture, true);
    this.object.add(this.bike.object, this.rider.object);
    this.object.traverse((child) => {
      child.castShadow = true;
      if (child instanceof THREE.Mesh) finish?.(child);
    });
    this.crank = phase;
  }

  update(dtS: number, cadenceRpm: number, speedMs: number, grade: number) {
    this.held += dtS;
    const next = postureFor(cadenceRpm, speedMs, grade, this.posture);
    if (next !== this.posture && this.held > HOLD_S) {
      this.posture = next;
      this.held = 0;
      this.rider.setPosture(next);
    }
    this.crank += (cadenceRpm / 60) * Math.PI * 2 * dtS;
    this.wheel += (speedMs / this.bike.fit.wheelRadius) * dtS;
    const effort = Math.min(
      1,
      Math.max(0.15, (cadenceRpm - 60) / 60 + grade * 4),
    );
    this.rider.pose(this.crank, dtS, effort);
    this.bike.setCrank(this.crank, this.rider.pedalPitch(this.crank));
    this.bike.setWheels(this.wheel);
  }

  dispose() {
    this.rider.dispose();
    this.bike.dispose();
  }
}
