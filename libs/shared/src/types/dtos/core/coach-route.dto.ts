import { z } from 'zod';

import type { RoutePoint } from './training-route.dto';

export const COACH_ROUTE_NAME_MAX_LENGTH = 100;
/** A library to choose from by eye; far more than a coach plans with */
export const MAX_COACH_ROUTES = 500;

const name = z.string().trim().min(1).max(COACH_ROUTE_NAME_MAX_LENGTH);

/** Beside the GPX file; without a name, the file's own */
export const uploadCoachRouteDtoSchema = z.object({ name: name.optional() });
export type UploadCoachRouteDto = z.infer<typeof uploadCoachRouteDtoSchema>;

export const createCoachRouteFromRunDtoSchema = z.object({
  /** Event of one of the coach's own runs */
  activityEventId: z.number().int().positive(),
});
export type CreateCoachRouteFromRunDto = z.infer<
  typeof createCoachRouteFromRunDtoSchema
>;

export const renameCoachRouteDtoSchema = z.object({ name });
export type RenameCoachRouteDto = z.infer<typeof renameCoachRouteDtoSchema>;

/** A route the coach keeps to plan with */
export interface CoachRouteDto {
  coachRouteId: number;
  name: string;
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
