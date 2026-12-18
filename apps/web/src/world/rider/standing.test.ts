import { describe, expect, it } from 'vitest';

import { BONE, proportions, standing } from './anatomy';

describe('a figure on foot', () => {
  const body = proportions(1.78, 0.45);

  it('stands on the ground, its head at the top', () => {
    for (const kind of ['watch', 'cheer', 'clap', 'wave'] as const) {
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

  it('cheers with both fists above the head, watches with them at the hips', () => {
    const cheer = standing(body, 'cheer');
    const watch = standing(body, 'watch');
    const head = cheer[BONE.head].at.y;
    for (const hand of [BONE.handL, BONE.handR]) {
      expect(cheer[hand].at.y).toBeGreaterThan(head);
      expect(watch[hand].at.y).toBeLessThan(watch[BONE.pelvis].at.y + 0.1);
    }
    const wave = standing(body, 'wave');
    expect(wave[BONE.handL].at.y).toBeGreaterThan(head);
    expect(wave[BONE.handR].at.y).toBeLessThan(head);
  });
});
