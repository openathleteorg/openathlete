/**
 * The world's colours, in one place for the art pass to come. Flat colours
 * per facet, no textures: the low-poly look, and nothing to download.
 */
export const PALETTE = {
  skyTop: 0x5a9bd8,
  skyHorizon: 0xcfe3ee,
  sun: 0xfff1d6,
  hemisphereSky: 0xd6ecff,
  hemisphereGround: 0x4b5a35,
  grass: [0x6fa34a, 0x7bb04f, 0x5e9443, 0x86b85a],
  meadow: 0x9cc063,
  verge: 0x9a9468,
  sand: 0xd8c690,
  rock: 0x8c8a84,
  rockDark: 0x6f6d68,
  snow: 0xf1f3f5,
  water: 0x3f86ad,
  asphalt: 0x3d4045,
  roadLine: 0xf2f2ee,
  trunk: 0x6b4a2f,
  pine: 0x2f6b3c,
  broadleaf: 0x4f8f3a,
  jersey: 0x2f7fe0,
  shorts: 0x1c2233,
  skin: 0xe0b48f,
  helmet: 0xf4f4f4,
  bike: 0x18205a,
  tyre: 0x15171a,
} as const;
