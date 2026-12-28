import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';

import { pedalAt, proportions } from './anatomy';
import { prepareDetail } from './detail';
import { readFromDisk } from './people-on-disk';
import { buildRider } from './rider';
import {
  type BikeFit,
  DEFAULT_RIDER,
  type Posture,
  type RiderModel,
} from './spec';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const FIT: BikeFit = {
  saddle: v(-0.12, 0.98, 0),
  hoods: [v(0.44, 0.92, 0.2), v(0.44, 0.92, -0.2)],
  drops: [v(0.48, 0.8, 0.2), v(0.48, 0.8, -0.2)],
  bottomBracket: v(0, 0.27, 0),
  crankLength: 0.1725,
  pedalOffset: 0.075,
  wheelRadius: 0.35,
};
const POSTURES: Posture[] = ['hoods', 'tops', 'aero', 'climb', 'sprint'];
const DT = 1 / 60;
const RATE = (90 / 60) * Math.PI * 2;

describe('a rider on the move', () => {
  let rider: RiderModel;
  const body = () => proportions(DEFAULT_RIDER.height, 'm');
  const bone = (name: string) => rider.object.getObjectByName(name)!;
  /** Where a joint is over the road, whatever way the bike is tipped */
  const onRoad = (name: string) =>
    bone(name).position.clone().applyEuler(rider.object.rotation);
  /** The farthest a foot is from its pedal */
  const offPedals = (crank: number) =>
    Math.max(
      ...([1, -1] as const).map((side) => {
        const foot = bone(side === 1 ? 'footL' : 'footR');
        const angle = crank + (side === 1 ? Math.PI : 0);
        const pitch = rider.pedalPitch(crank)[side === 1 ? 0 : 1];
        const [f, u] = body().ankleToSpindle;
        const spindle = v(f, u, 0)
          .applyAxisAngle(v(0, 0, 1), pitch)
          .add(foot.position);
        return spindle.distanceTo(pedalAt(FIT, angle, side));
      }),
    );

  beforeAll(async () => {
    readFromDisk();
    await prepareDetail();
    rider = buildRider(DEFAULT_RIDER, 'game');
    rider.mount(FIT);
  });

  it('never leaves a pedal, nor lets the arms run short, in any posture', () => {
    let crank = 0;
    for (const posture of POSTURES) {
      rider.setPosture(posture, true);
      for (let i = 0; i < 240; i += 1) {
        crank += RATE * DT;
        rider.pose(crank, DT, i / 240);
        expect(offPedals(crank)).toBeLessThan(0.002);
        for (const side of ['L', 'R']) {
          const reach = bone(`hand${side}`).position.distanceTo(
            bone(`upper${side}`).position,
          );
          expect(reach).toBeLessThan((body().upper + body().fore) * 0.999);
        }
      }
    }
  });

  it('tips the bike away from the pushing leg out of the saddle only', () => {
    const most = (posture: Posture) => {
      rider.setPosture(posture, true);
      let max = 0;
      for (let crank = 0; crank < 40; crank += RATE * DT) {
        rider.pose(crank, DT, 0.5);
        if (crank < 20) continue;
        const tip = rider.object.rotation.x;
        max = Math.max(max, Math.abs(tip));
        // The right pedal well into its push: over to the left
        if (posture === 'climb' && Math.cos(crank - 0.55) > 0.9)
          expect(tip).toBeGreaterThan(0.03);
      }
      return max;
    };
    expect(most('hoods')).toBeLessThan(0.02);
    expect(most('climb')).toBeGreaterThan(0.06);
  });

  it('goes from any posture to any other without a jump', () => {
    const watched = ['pelvis', 'head', 'foreL', 'foreR', 'handL', 'handR'];
    let crank = 0;
    for (const a of POSTURES)
      for (const b of POSTURES) {
        if (a === b) continue;
        rider.setPosture(a, true);
        for (let i = 0; i < 90; i += 1)
          rider.pose((crank += RATE * DT), DT, 0.4);
        let last = watched.map(onRoad);
        rider.setPosture(b);
        for (let i = 0; i < 180; i += 1) {
          rider.pose((crank += RATE * DT), DT, 0.4);
          expect(offPedals(crank)).toBeLessThan(0.002);
          const now = watched.map(onRoad);
          for (const [k, name] of watched.entries())
            expect(
              now[k].distanceTo(last[k]),
              `${name}, ${a} to ${b}, frame ${i}`,
            ).toBeLessThan(0.035);
          last = now;
        }
      }
  });
});
