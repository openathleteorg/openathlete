import { describe, expect, it } from 'vitest';

import { Smoothness } from './smoothness';

/** Draws for `seconds`, each frame as long as `cost` says at that level */
function ride(
  keeper: Smoothness,
  seconds: number,
  cost: (level: number) => number,
  from = 0,
) {
  let now = from;
  let changes = 0;
  while (now < from + seconds * 1000) {
    now += cost(keeper.level);
    if (keeper.tick(now)) changes += 1;
  }
  return { now, changes };
}

describe('keeping the ride smooth', () => {
  it('leaves a smooth picture alone', () => {
    const keeper = new Smoothness(4);
    expect(ride(keeper, 120, () => 16.7).changes).toBe(0);
  });

  it('relieves a slow one until it is smooth, and settles there', () => {
    const keeper = new Smoothness(4);
    const cost = (level: number) => Math.max(16.7, 40 - level * 10);
    const { now } = ride(keeper, 15, cost);
    expect(keeper.level).toBe(2);
    // Tries again now and then, ever more rarely: never see-sawing
    expect(ride(keeper, 600, cost, now).changes).toBeLessThan(12);
  });

  it('gives everything back where the relief changes nothing', () => {
    const keeper = new Smoothness(4);
    ride(keeper, 60, () => 33.3);
    expect(keeper.level).toBe(0);
    expect(keeper.struggling).toBe(false);
  });

  it('says when all the relief is not enough', () => {
    const keeper = new Smoothness(4);
    ride(keeper, 60, (level) => 100 - level * 10);
    expect(keeper.level).toBe(4);
    expect(keeper.struggling).toBe(true);
  });

  it('does not take a sleeping tab for a slow picture', () => {
    const keeper = new Smoothness(4);
    let now = 0;
    for (let i = 0; i < 50; i += 1)
      expect(keeper.tick((now += 5000))).toBe(false);
    expect(keeper.level).toBe(0);
  });
});
