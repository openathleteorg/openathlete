import { describe, expect, it } from 'vitest';

import { inSight } from './scatter-layers';

const sight = { x: 100, z: 50, dx: 1, dz: 0, half: 0.9 };

describe('what the camera sees', () => {
  it('leaves out what is behind it, and keeps what it may soon turn to', () => {
    expect(inSight(sight, 600, 50)).toBe(true);
    expect(inSight(sight, -400, 50)).toBe(false);
    expect(inSight(sight, 100, 550)).toBe(false);
    // Just out of the picture, 1.2 rad aside
    expect(
      inSight(sight, 100 + 500 * Math.cos(1.2), 50 + 500 * Math.sin(1.2)),
    ).toBe(true);
  });

  it('keeps everything close by, and all round when it looks down', () => {
    expect(inSight(sight, 70, 50)).toBe(true);
    expect(inSight({ ...sight, half: Math.PI }, -400, 50)).toBe(true);
  });
});
