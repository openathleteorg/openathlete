import { beforeAll, describe, expect, it } from 'vitest';

import { BONE, type Proportions, proportions, standing } from './anatomy';
import { bodyMeta, preparePeople } from './people';
import { readFromDisk } from './people-on-disk';

describe('a figure on foot', () => {
  let body: Proportions;
  beforeAll(async () => {
    readFromDisk();
    await preparePeople();
    body = proportions(1.78, 'm');
  });

  it('stands on the ground, its head at the top', () => {
    for (const kind of ['watch', 'cheer', 'clap', 'wave', 'flag'] as const) {
      const pose = standing(body, kind);
      for (const foot of [BONE.footL, BONE.footR]) {
        expect(pose[foot].at.y).toBeGreaterThan(0.05);
        expect(pose[foot].at.y).toBeLessThan(0.12);
      }
      expect(pose[BONE.head].at.y).toBeGreaterThan(1.4);
      expect(pose[BONE.head].at.y).toBeLessThan(1.65);
      // Upright: the hips over the feet
      expect(
        Math.abs(pose[BONE.pelvis].at.x - pose[BONE.footL].at.x),
      ).toBeLessThan(0.1);
    }
  });

  it('keeps its shoulders at the height they are modelled, not a rider’s', () => {
    const { joints } = bodyMeta('m');
    const modelled = joints.upperL.down[1] - joints.thighL.stand[1];
    const pose = standing(body, 'watch');
    const stood = pose[BONE.upperL].at.y - pose[BONE.thighL].at.y;
    expect(stood).toBeCloseTo(modelled, 3);
    // A raised arm lifts its shoulder
    const cheer = standing(body, 'cheer');
    expect(cheer[BONE.upperR].at.y).toBeGreaterThan(
      pose[BONE.upperR].at.y + 0.02,
    );
  });

  it('cheers with both fists above the head, watches with them at the hips', () => {
    const cheer = standing(body, 'cheer');
    const watch = standing(body, 'watch');
    const head = cheer[BONE.head].at.y;
    for (const hand of [BONE.handL, BONE.handR]) {
      expect(cheer[hand].at.y).toBeGreaterThan(head);
      expect(watch[hand].at.y).toBeLessThan(watch[BONE.pelvis].at.y + 0.1);
    }
    const wave = standing(body, 'wave');
    expect(wave[BONE.handR].at.y).toBeGreaterThan(head);
    expect(wave[BONE.handL].at.y).toBeLessThan(head);
    // The flag is in the left fist
    const flag = standing(body, 'flag');
    expect(flag[BONE.handL].at.y).toBeGreaterThan(head);
    expect(flag[BONE.handR].at.y).toBeLessThan(head);
  });
});
