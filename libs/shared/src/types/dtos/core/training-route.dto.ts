import { z } from 'zod';

import { SPORT_TYPE } from '../../misc';

/**
 * Sports a route can be planned for, and taken from. Not virtual runs: their
 * track is a place in a game, or nowhere.
 */
export const ROUTE_SPORTS = [
  SPORT_TYPE.RUNNING,
  SPORT_TYPE.TRAIL_RUNNING,
] as const;

export const isRouteSport = (sport: SPORT_TYPE | string): boolean =>
  (ROUTE_SPORTS as readonly string[]).includes(sport);

/** Metres; a query string carries them as text */
const metres = z.coerce.number().min(0).max(1_000_000).optional();

/** Narrows the earlier runs a route can be taken from */
export const routeCandidatesQuerySchema = z.object({
  /** Part of the activity's name */
  name: z.string().trim().max(100).optional(),
  /** One of the run sports; both without it */
  sport: z.enum(ROUTE_SPORTS).optional(),
  minDistance: metres,
  maxDistance: metres,
  minElevationGain: metres,
  maxElevationGain: metres,
  /** Only runs from this moment on */
  since: z.coerce.date().optional(),
  /** `nextCursor` of the previous page */
  cursor: z.coerce.number().int().positive().optional(),
});

export type RouteCandidatesQuery = z.infer<typeof routeCandidatesQuerySchema>;

/** An earlier run with a GPS track */
export interface RouteCandidateDto {
  /** Event of the activity */
  eventId: number;
  name: string;
  startDate: Date;
  sport: SPORT_TYPE;
  /** Metres */
  distance: number;
  /** Metres */
  elevationGain: number;
  /** Who the recording comes from, when they must be named */
  source: string | null;
}

export interface RouteCandidatesDto {
  /** Newest first */
  runs: RouteCandidateDto[];
  /** Null once there is nothing older */
  nextCursor: number | null;
}

export const setTrainingRouteDtoSchema = z.object({
  /** Event of the activity to take the route from */
  activityEventId: z.number().int().positive(),
});

export type SetTrainingRouteDto = z.infer<typeof setTrainingRouteDtoSchema>;

/** Latitude and longitude in degrees, altitude in metres when known */
export type RoutePoint = [number, number, number | null];

/** The route planned for a session */
export interface TrainingRouteDto {
  /** Name of the activity it was taken from */
  name: string;
  /** Metres, as recorded */
  distance: number;
  /** Metres, as recorded */
  elevationGain: number;
  points: RoutePoint[];
  /** Who the track comes from, when they must be named */
  source: string | null;
  /** When the route was run */
  recordedAt: Date;
}
