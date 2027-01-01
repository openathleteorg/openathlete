import { z } from 'zod';

import {
  ROUTE_SPORTS,
  type RoutePoint,
  type RouteSport,
} from './training-route.dto';

export const COACH_ROUTE_NAME_MAX_LENGTH = 100;
/** A library to choose from by eye; far more than a coach plans with */
export const MAX_COACH_ROUTES = 500;

const name = z.string().trim().min(1).max(COACH_ROUTE_NAME_MAX_LENGTH);
const sport = z.enum(ROUTE_SPORTS);

/**
 * Beside the GPX file; without a name or a sport, the file's own. The app
 * always asks for the sport, but its earlier versions do not send one.
 */
export const uploadCoachRouteDtoSchema = z.object({
  name: name.optional(),
  sport: sport.optional(),
});
export type UploadCoachRouteDto = z.infer<typeof uploadCoachRouteDtoSchema>;

export const createCoachRouteFromRunDtoSchema = z.object({
  /** Event of one of the coach's own activities */
  activityEventId: z.number().int().positive(),
});
export type CreateCoachRouteFromRunDto = z.infer<
  typeof createCoachRouteFromRunDtoSchema
>;

export const updateCoachRouteDtoSchema = z
  .object({ name: name.optional(), sport: sport.optional() })
  .refine((dto) => dto.name !== undefined || dto.sport !== undefined, {
    message: 'Nothing to change',
  });
export type UpdateCoachRouteDto = z.infer<typeof updateCoachRouteDtoSchema>;

/** A route the coach keeps to plan with */
export interface CoachRouteDto {
  coachRouteId: number;
  name: string;
  /** Null for a route kept before its sport was asked */
  sport: RouteSport | null;
  /** Metres */
  distance: number;
  /** Metres; null when the track has no altitude */
  elevationGain: number | null;
  /** Who the track comes from, when they must be named */
  source: string | null;
  createdAt: Date;
}

export interface CoachRouteDetailsDto extends CoachRouteDto {
  points: RoutePoint[];
}
