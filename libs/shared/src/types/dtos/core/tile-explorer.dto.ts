import { z } from 'zod';

const tileKeySchema = z.number().int().nonnegative();

/**
 * The tile explorer of an athlete: the map tiles their recordings went
 * through. Tiles are keys of OpenStreetMap's grid at zoom 14 (tileOfKey).
 */
export const statisticsTilesSchema = z.object({
  /** Every tile visited, whenever it was, sorted */
  tiles: z.array(tileKeySchema),
  /** Those visited for the first time in the period asked for */
  newTiles: z.array(tileKeySchema),
  /** The largest block of visited tiles without a gap; x and y are its north-west tile */
  square: z
    .object({
      x: z.number().int(),
      y: z.number().int(),
      size: z.number().int().positive(),
    })
    .nullable(),
  /** The largest connected group of tiles whose four neighbours are visited */
  cluster: z.array(tileKeySchema),
  /** Tiles visited for the first time, year by year, oldest first */
  years: z.array(z.object({ year: z.number().int(), tiles: z.number().int() })),
  /** Recordings not read yet: the figures still grow while this is not 0 */
  pending: z.number().int().nonnegative(),
});
export type StatisticsTilesDto = z.infer<typeof statisticsTilesSchema>;
