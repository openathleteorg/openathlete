import * as THREE from 'three';

import { cloneBike } from '../rider/bike';
import { type RiderLook, riderSpecOf } from '../rider/look';
import { buildRider } from '../rider/rider';
import type { BikeModel, RiderModel } from '../rider/spec';
import { Pedalling } from './pedalling';
import { finishHair } from './world-rider';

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
  private readonly pedalling: Pedalling;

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
    this.object.add(this.bike.object, this.rider.object);
    this.object.traverse((child) => {
      child.castShadow = true;
      if (child instanceof THREE.Mesh) finish?.(child);
    });
    if (finish) finishHair(this.rider, finish);
    this.pedalling = new Pedalling(phase);
  }

  update(dtS: number, cadenceRpm: number, speedMs: number, grade: number) {
    this.pedalling.ride(this.rider, this.bike, dtS, cadenceRpm, speedMs, grade);
  }

  dispose() {
    this.rider.dispose();
    this.bike.dispose();
  }
}
