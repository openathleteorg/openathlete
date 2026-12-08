import { describe, expect, it } from 'vitest';

import { WORLD_CATALOGUE } from '@openathlete/shared';

import { DEFAULT_LOOK, type RiderLook, lookSchema } from '../rider/look';
import {
  LOOK_KEY,
  keepOwned,
  lookItems,
  nextGoal,
  owns,
  triedOn,
} from './shop';

describe('the shop and the look', () => {
  it('sells only what the rider can wear', () => {
    for (const item of WORLD_CATALOGUE) {
      const look = lookSchema.parse({
        ...DEFAULT_LOOK,
        [LOOK_KEY[item.kind]]: item.value,
      });
      expect(look[LOOK_KEY[item.kind]], item.id).toBe(item.value);
    }
  });

  it('gives everyone the default look for free', () => {
    expect(lookItems(DEFAULT_LOOK).every((item) => item.price === 0)).toBe(
      true,
    );
    expect(triedOn(DEFAULT_LOOK, new Set(), 1)).toEqual([]);
  });

  it('puts back what was only tried on, keeps what is owned', () => {
    const tried: RiderLook = {
      ...DEFAULT_LOOK,
      frame: 'climber',
      bike: 0xe2432f,
    };
    const owned = new Set(['bike:e2432f']);
    expect(triedOn(tried, owned, 1).map((i) => i.id)).toEqual([
      'frame:climber',
    ]);
    expect(keepOwned(tried, DEFAULT_LOOK, owned, 1)).toEqual({
      ...DEFAULT_LOOK,
      bike: 0xe2432f,
    } satisfies RiderLook);
  });

  it('points to the cheapest thing to save for, dreams last', () => {
    expect(nextGoal(new Set(), 1)?.price).toBe(70);
    const everything = new Set(
      WORLD_CATALOGUE.filter((i) => !i.dream).map((i) => i.id),
    );
    // The only dream open at level 1 is none: at 10, the gold helmet
    expect(nextGoal(everything, 1)).toBeNull();
    expect(nextGoal(everything, 10)?.id).toBe('helmet:d4af37');
  });

  it('gives a level’s reward from that level on, and opens items by level', () => {
    const reward = WORLD_CATALOGUE.find((i) => i.price === 0 && i.level)!;
    expect(owns(new Set(), reward, reward.level! - 1)).toBe(false);
    expect(owns(new Set(), reward, reward.level!)).toBe(true);
    // Not reached yet: never the next thing to save for
    const gravel = WORLD_CATALOGUE.find((i) => i.id === 'frame:gravel')!;
    const allBut = new Set(
      WORLD_CATALOGUE.filter((i) => i.id !== gravel.id).map((i) => i.id),
    );
    expect(nextGoal(allBut, gravel.level! - 1)).toBeNull();
    expect(nextGoal(allBut, gravel.level!)?.id).toBe(gravel.id);
  });
});
