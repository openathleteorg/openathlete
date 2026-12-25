import { z } from 'zod';

import { sexOf } from './people';
import {
  type BikeSpec,
  DEFAULT_BIKE,
  DEFAULT_RIDER,
  type FrameStyle,
  type HairStyle,
  type HelmetStyle,
  type JerseyPattern,
  type RiderSpec,
  type WheelStyle,
} from './spec';

/**
 * What a player chooses for their rider in World: a few choices, each a
 * handful of options, against the hundred knobs of the dev garage. The
 * rest of the rider and the bike follow from them (see riderSpecOf,
 * bikeSpecOf). Kept on the device with the World settings.
 */

/** Skin tones, light to dark */
export const SKINS = [
  0xeed7c8, 0xdcbaa0, 0xc49c7c, 0xa27a5c, 0x7e5842, 0x563c2e,
] as const;

/** The faces: an index into the rider's six (see head.ts) */
export const FACES = [0, 1, 2, 3, 4, 5] as const;

export const HAIRS = [
  'short',
  'curly',
  'long',
  'ponytail',
  'buzz',
  'bald',
] as const satisfies readonly HairStyle[];

export const HAIR_COLOURS = [
  0x16120f, 0x4a3222, 0x8a5a32, 0xc9964f, 0xe6cf8f, 0xa33b1f,
] as const;

export const BEARDS = ['none', 'stubble', 'beard'] as const;

/** The jersey's colours: World's palette */
export const JERSEY_COLOURS = [
  0x2f7fe0, 0x4cffa9, 0xff8c5c, 0xd078f7, 0xffd166, 0xffffff, 0x13205f,
  0x16171c, 0xe2432f, 0x1f8a46, 0xff7ab6, 0x00b3a4, 0xd4af37,
  // The levels' rewards
  0x8b5cff, 0x0b6e4f, 0x7a1f3d, 0x3a86ff, 0xc0c6d6, 0x101010,
] as const;

export const JERSEY_DESIGNS = [
  'plain',
  'band',
  'stripes',
  'sash',
  'hoops',
  'dots',
  'gradient',
  'panels',
] as const satisfies readonly JerseyPattern[];

export const HELMET_COLOURS = [
  0xf4f4f0, 0x16171c, 0x13205f, 0x6ec1fc, 0x4cffa9, 0xff8c5c, 0xe2432f,
  0xd4af37, 0xffd166, 0xff7ab6, 0x8b5cff,
] as const;

export const HELMET_STYLES = [
  'road',
  'classic',
  'aero',
] as const satisfies readonly HelmetStyle[];

export const BIKE_COLOURS = [
  0x13205f, 0x16171c, 0xf6f4ee, 0xe2432f, 0x6ec1fc, 0xf1c232, 0x1f8a46,
  0xff7ab6, 0xd078f7, 0xd4af37, 0x00b3a4, 0xff8c5c, 0x0b1440, 0xc0c6d6,
] as const;

export const FRAMES = [
  'aero',
  'endurance',
  'classic',
  'gravel',
  'climber',
] as const satisfies readonly FrameStyle[];

export const WHEELS = [
  'deep',
  'shallow',
  'mid',
  'spoked',
  'disc',
] as const satisfies readonly WheelStyle[];

/** One of these values; anything else (missing, removed) falls back */
const pick = <T extends readonly (string | number)[]>(
  values: T,
  fallback: T[number] = values[0],
) =>
  z
    .custom<T[number]>((value) => values.includes(value as T[number]))
    .catch(fallback);

export const lookSchema = z.object({
  skin: pick(SKINS, SKINS[1]),
  face: pick(FACES),
  hair: pick(HAIRS),
  hairColour: pick(HAIR_COLOURS, HAIR_COLOURS[1]),
  beard: pick(BEARDS),
  jersey: pick(JERSEY_COLOURS),
  design: pick(JERSEY_DESIGNS, 'band'),
  helmet: pick(HELMET_COLOURS),
  bike: pick(BIKE_COLOURS),
  // From the shop: a look from before it has the bike and helmet it had
  helmetStyle: pick(HELMET_STYLES),
  frame: pick(FRAMES),
  wheels: pick(WHEELS),
});

export type RiderLook = z.infer<typeof lookSchema>;

export const DEFAULT_LOOK: RiderLook = lookSchema.parse({});

/** One of each, at random: the editor's dice */
export function randomLook(random: () => number = Math.random): RiderLook {
  const one = <T>(values: readonly T[]) =>
    values[Math.floor(random() * values.length)];
  const face = one(FACES);
  return {
    skin: one(SKINS),
    face,
    hair: one(HAIRS),
    hairColour: one(HAIR_COLOURS),
    beard: sexOf(face) === 'f' ? 'none' : one(BEARDS),
    jersey: one(JERSEY_COLOURS),
    design: one(JERSEY_DESIGNS),
    helmet: one(HELMET_COLOURS),
    bike: one(BIKE_COLOURS),
    helmetStyle: one(HELMET_STYLES),
    frame: one(FRAMES),
    wheels: one(WHEELS),
  };
}

/** Relative luminance of an sRGB colour, 0 to 1 */
function luminance(hex: number) {
  const channel = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel((hex >> 16) & 255) +
    0.7152 * channel((hex >> 8) & 255) +
    0.0722 * channel(hex & 255)
  );
}

/** A colour that stands out on this one: night blue on light, white on dark */
const contrast = (hex: number) => (luminance(hex) > 0.45 ? 0x13205f : 0xf6f4ee);

/** The full rider for a look: kit and gear chosen to go with it */
export function riderSpecOf(look: RiderLook): RiderSpec {
  const second = contrast(look.jersey);
  return {
    ...DEFAULT_RIDER,
    skin: look.skin,
    face: look.face,
    hair: { style: look.hair, colour: look.hairColour },
    facialHair: look.beard,
    helmet: {
      style: look.helmetStyle,
      colour: look.helmet,
      accent: contrast(look.helmet) === 0x13205f ? look.jersey : second,
    },
    jersey: {
      ...DEFAULT_RIDER.jersey,
      pattern: look.design,
      primary: look.jersey,
      secondary: second,
      accent: second,
    },
    shorts: { ...DEFAULT_RIDER.shorts, accent: look.jersey },
    socks: { ...DEFAULT_RIDER.socks, accent: look.jersey },
    shoes: { ...DEFAULT_RIDER.shoes, accent: look.jersey },
  };
}

/**
 * The bike for a look: its frame and wheels as chosen, in the chosen
 * colour. A change of colour alone repaints the bike rather than
 * rebuilding it (see BikeModel.setFrameColour); a gravel frame rolls on
 * gravel tyres
 */
export function bikeSpecOf(look: RiderLook): BikeSpec {
  return {
    ...DEFAULT_BIKE,
    frameColour: look.bike,
    frame: look.frame,
    wheels: look.wheels,
    ...(look.frame === 'gravel' && { tyre: 'gravel', tyreWidth: 40 }),
    ...(look.frame === 'classic' && { tanWall: true }),
  };
}
