import { z } from 'zod';

/**
 * With more recordings than this left to read, the maps are "being
 * prepared" and nothing is drawn; with fewer, they are drawn without them
 */
export const MAPS_PREPARING_ABOVE = 20;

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
  /** More than MAPS_PREPARING_ABOVE are left to read: the rest is empty */
  preparing: z.boolean(),
});
export type StatisticsTilesDto = z.infer<typeof statisticsTilesSchema>;

/**
 * The heatmap of an athlete: the recordings of the period as simplified
 * lines (encodeTrack), each with what the map shows of it on a click. The
 * latest ones only when the period holds too many.
 */
export const statisticsHeatmapSchema = z.object({
  activities: z.array(
    z.object({
      eventId: z.number().int(),
      name: z.string(),
      /** When it started, ISO 8601 */
      startDate: z.string(),
      sport: z.string(),
      /** Lines in Google's encoded polyline format, separated by spaces */
      track: z.string(),
    }),
  ),
  /** Recordings with a line in the period, those past the limit included */
  total: z.number().int().nonnegative(),
  /** Recordings not read yet: lines still appear while this is not 0 */
  pending: z.number().int().nonnegative(),
  /** More than MAPS_PREPARING_ABOVE are left to read: the rest is empty */
  preparing: z.boolean(),
});
export type StatisticsHeatmapDto = z.infer<typeof statisticsHeatmapSchema>;
