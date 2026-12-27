import { z } from 'zod';

import { SPORT_TYPE } from '../../misc';
import type { RouteSurface } from './route-plan.dto';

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

/** The same without a session: the user's own runs, or an athlete's */
export const routeRunsQuerySchema = routeCandidatesQuerySchema.extend({
  athleteId: z.coerce.number().int().positive().optional(),
});

export type RouteRunsQuery = z.infer<typeof routeRunsQuerySchema>;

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
  /** m/s */
  averageSpeed: number;
  /** Who the recording comes from, when they must be named */
  source: string | null;
}

export interface RouteCandidatesDto {
  /** Newest first */
  runs: RouteCandidateDto[];
  /** Null once there is nothing older */
  nextCursor: number | null;
}

export const setTrainingRouteDtoSchema = z.union([
  /** Event of the athlete's activity to take the route from */
  z.object({ activityEventId: z.number().int().positive() }).strict(),
  /** One of the routes the user keeps */
  z.object({ coachRouteId: z.number().int().positive() }).strict(),
]);

export type SetTrainingRouteDto = z.infer<typeof setTrainingRouteDtoSchema>;

/** Latitude and longitude in degrees, altitude in metres when known */
export type RoutePoint = [number, number, number | null];

/** The route planned for a session */
export interface TrainingRouteDto {
  /** Name of the activity, or of the kept route, it was taken from */
  name: string;
  /** Metres */
  distance: number;
  /** Metres; null when the track has no altitude */
  elevationGain: number | null;
  /** Metres; null when the track has no altitude */
  descent: number | null;
  /** Percent over the steepest 100 m uphill; null without altitudes */
  grade: number | null;
  /**
   * What it runs on; null until it was looked up, empty when the routing
   * service does not know the way
   */
  surfaces: RouteSurface[] | null;
  points: RoutePoint[];
  /** Who the track comes from, when they must be named */
  source: string | null;
  /** When the athlete ran it; null for a kept route */
  recordedAt: Date | null;
  /**
   * Whether the reader may keep a changed copy: an athlete of any route in
   * their sessions, a coach only of a route that is among their own
   */
  editable: boolean;
}
