import { describe, expect, it } from 'vitest';

import {
  DEFAULT_LOOK,
  JERSEY_COLOURS,
  SKINS,
  bikeSpecOf,
  lookSchema,
  randomLook,
  riderSpecOf,
} from './look';

describe('rider look', () => {
  it('falls back, choice by choice, on what it no longer offers', () => {
    const look = lookSchema.parse({
      skin: 0x123456,
      hair: 'mohawk',
      jersey: JERSEY_COLOURS[2],
    });
    expect(look.skin).toBe(DEFAULT_LOOK.skin);
    expect(look.hair).toBe(DEFAULT_LOOK.hair);
    expect(look.jersey).toBe(JERSEY_COLOURS[2]);
  });

  it('starts from a mid skin tone and a banded jersey', () => {
    expect(DEFAULT_LOOK.skin).toBe(SKINS[1]);
    expect(DEFAULT_LOOK.design).toBe('band');
  });

  it('dresses a whole rider and bike from any look', () => {
    for (let i = 0; i < 20; i += 1) {
      const look = randomLook();
      expect(lookSchema.parse(look)).toEqual(look);
      const rider = riderSpecOf(look);
      expect(rider.jersey.primary).toBe(look.jersey);
      expect(rider.hair.style).toBe(look.hair);
      expect(bikeSpecOf(look).frameColour).toBe(look.bike);
    }
  });
});
