import { z } from 'zod';

import { SPORT_TYPE } from '../../misc';
import { SPORT_GROUPS } from './statistics.dto';

/**
 * Sports a route can be planned for, and taken from, as the statistics group
 * them. E-bikes are left out there, but go the same ways. Not virtual runs or
 * rides: their track is a place in a game, or nowhere. Nor alpine skiing and
 * snowboarding: lifts and pistes are no route to plan.
 */
export const ROUTE_SPORT_GROUPS = {
  RUNNING: SPORT_GROUPS.RUNNING,
  CYCLING: [
    ...SPORT_GROUPS.CYCLING,
    SPORT_TYPE.E_BIKE_RIDE,
    SPORT_TYPE.E_MOUNTAIN_BIKE_RIDE,
  ],
  SKIING: SPORT_GROUPS.SKIING,
} as const satisfies Record<string, readonly SPORT_TYPE[]>;
export type RouteSportGroup = keyof typeof ROUTE_SPORT_GROUPS;

export const ROUTE_SPORTS = [
  ...ROUTE_SPORT_GROUPS.RUNNING,
  ...ROUTE_SPORT_GROUPS.CYCLING,
  ...ROUTE_SPORT_GROUPS.SKIING,
] as const;
export type RouteSport = (typeof ROUTE_SPORTS)[number];

export const isRouteSport = (sport: SPORT_TYPE | string): sport is RouteSport =>
  (ROUTE_SPORTS as readonly string[]).includes(sport);

/** The group of a sport, null when it takes no route */
export const routeSportGroup = (
  sport: SPORT_TYPE | string,
): RouteSportGroup | null =>
  (Object.keys(ROUTE_SPORT_GROUPS) as RouteSportGroup[]).find((group) =>
    (ROUTE_SPORT_GROUPS[group] as readonly string[]).includes(sport),
  ) ?? null;

/** Metres; a query string carries them as text */
const metres = z.coerce.number().min(0).max(1_000_000).optional();

/** Narrows the earlier activities a route can be taken from */
export const routeCandidatesQuerySchema = z.object({
  /** Part of the activity's name */
  name: z.string().trim().max(100).optional(),
  /** One sport; every sport with routes without it or `group` */
  sport: z.enum(ROUTE_SPORTS).optional(),
  /** The sports of a group; `sport` wins over it */
  group: z.enum(['RUNNING', 'CYCLING', 'SKIING']).optional(),
  minDistance: metres,
  maxDistance: metres,
  minElevationGain: metres,
  maxElevationGain: metres,
  /** Only activities from this moment on */
  since: z.coerce.date().optional(),
  /** `nextCursor` of the previous page */
  cursor: z.coerce.number().int().positive().optional(),
});

export type RouteCandidatesQuery = z.infer<typeof routeCandidatesQuerySchema>;

/** The same without a session: the user's own activities, or an athlete's */
export const routeRunsQuerySchema = routeCandidatesQuerySchema.extend({
  athleteId: z.coerce.number().int().positive().optional(),
});

export type RouteRunsQuery = z.infer<typeof routeRunsQuerySchema>;

/** An earlier run, ride or ski session with a GPS track */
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
  points: RoutePoint[];
  /** Who the track comes from, when they must be named */
  source: string | null;
  /** When the athlete went there; null for a kept route */
  recordedAt: Date | null;
}
