import { z } from 'zod';

import { COACH_ROUTE_NAME_MAX_LENGTH } from './coach-route.dto';
import type { RoutingLimit } from './routing-service.dto';
import type { RoutePoint } from './training-route.dto';

/** The terms of openrouteservice and OpenStreetMap: both are named */
export const ROUTE_PLAN_CREDIT =
  '© openrouteservice.org by HeiGIT, © OpenStreetMap contributors';
/** Between the start and the end */
export const MAX_WAYPOINTS = 20;
/** Metres a loop can be asked for */
export const MIN_LOOP_DISTANCE = 1_000;
export const MAX_LOOP_DISTANCE = 100_000;
/** Far more than the service answers with for a day's running */
export const MAX_PLANNED_POINTS = 20_000;
/** Loops shown to choose from */
export const LOOP_SUGGESTIONS = 3;
/** Loops compared when the user asked for certain ways or climbs */
export const LOOPS_COMPARED = 10;

/** Ways that feel different under the feet, `unknown` and `other` last */
export const SURFACE_GROUPS = [
  'paved',
  'cobble',
  'gravel',
  'nature',
  'other',
  'unknown',
] as const;
export type SurfaceGroup = (typeof SURFACE_GROUPS)[number];
/** A kind of ground, and the percent of the way on it */
export interface RouteSurface {
  group: SurfaceGroup;
  share: number;
}
export const PREFERRED_SURFACES = [
  'paved',
  'cobble',
  'gravel',
  'nature',
] as const satisfies readonly SurfaceGroup[];
export type PreferredSurface = (typeof PREFERRED_SURFACES)[number];

export const TERRAINS = ['any', 'flat', 'rolling', 'hilly'] as const;
export type Terrain = (typeof TERRAINS)[number];

/** Latitude and longitude in degrees */
const positionSchema = z.tuple([
  z.number().min(-90).max(90),
  z.number().min(-180).max(180),
]);
export type RoutePosition = z.infer<typeof positionSchema>;

const ascent = z.number().min(0).max(10_000).optional();

/** Latitude, longitude, and altitude when known */
const routePointSchema = z.tuple([
  z.number().min(-90).max(90),
  z.number().min(-180).max(180),
  z.number().min(-1_000).max(10_000).nullable(),
]);

/** A part of a route that stays as it is */
const keptLegSchema = z
  .object({
    points: z.array(routePointSchema).min(2).max(MAX_PLANNED_POINTS),
    /** As in `PlannedRouteDto`; empty when nothing is known of the ground */
    segments: z
      .array(
        z.tuple([
          z.number().int().min(0),
          z.number().int().min(0),
          z.enum(SURFACE_GROUPS),
        ]),
      )
      .max(MAX_PLANNED_POINTS)
      .default([]),
  })
  .strict()
  .refine(
    ({ points, segments }) =>
      segments.every(([from, to]) => from < to && to < points.length),
    { message: 'A segment outside of the points', path: ['segments'] },
  );
export type KeptLeg = z.infer<typeof keptLegSchema>;

export const planRouteDtoSchema = z
  .object({
    /** One point asks for loops from there, more for the way through them */
    points: z
      .array(positionSchema)
      .min(1)
      .max(MAX_WAYPOINTS + 2),
    /** Metres of the loop; only with a single point */
    distance: z
      .number()
      .min(MIN_LOOP_DISTANCE)
      .max(MAX_LOOP_DISTANCE)
      .optional(),
    /** Another number suggests other loops */
    seed: z.number().int().min(1).max(1_000_000).default(1),
    /** Hiking paths too */
    trail: z.boolean().default(false),
    green: z.boolean().default(false),
    quiet: z.boolean().default(false),
    surfaces: z
      .array(z.enum(PREFERRED_SURFACES))
      .max(PREFERRED_SURFACES.length)
      .default([]),
    terrain: z.enum(TERRAINS).default('any'),
    /** Metres; in place of what the terrain stands for */
    minAscent: ascent,
    maxAscent: ascent,
    /** Percent, over the steepest 100 m */
    maxGrade: z.number().min(1).max(40).optional(),
    /**
     * To change a route: the way from each point to the next as it is, null
     * where a new one is wanted
     */
    kept: z
      .array(keptLegSchema.nullable())
      .max(MAX_WAYPOINTS + 1)
      .optional(),
  })
  .strict()
  .refine(({ points, kept }) => !kept || kept.length === points.length - 1, {
    message: 'One part between each two points',
    path: ['kept'],
  })
  .refine(
    ({ kept }) =>
      (kept ?? []).reduce((sum, leg) => sum + (leg?.points.length ?? 0), 0) <=
      MAX_PLANNED_POINTS,
    { message: 'Too many points', path: ['kept'] },
  )
  .refine(
    ({ points, distance }) =>
      (points.length === 1) === (distance !== undefined),
    { message: 'A distance goes with a single point', path: ['distance'] },
  )
  .refine(
    ({ minAscent, maxAscent }) =>
      minAscent === undefined ||
      maxAscent === undefined ||
      minAscent <= maxAscent,
    { message: 'More climbing at least than at most', path: ['maxAscent'] },
  );
export type PlanRouteDto = z.infer<typeof planRouteDtoSchema>;
/** As sent: what is left out has a default */
export type PlanRouteInput = z.input<typeof planRouteDtoSchema>;

/** Where a route misses what was asked for */
export interface RouteMismatch {
  kind: 'ascent_low' | 'ascent_high' | 'grade_high' | 'grade_unknown';
  /** Metres or percent; null when unknown */
  value: number | null;
  limit: number;
}

export interface PlannedRouteDto {
  /** Not simplified yet: that happens when it is kept */
  points: RoutePoint[];
  /** Metres */
  distance: number;
  /** Metres; null without altitudes */
  ascent: number | null;
  descent: number | null;
  /** Percent over the steepest 100 m uphill; null without altitudes */
  grade: number | null;
  /** Percent of the way, most first */
  surfaces: RouteSurface[];
  /** First and last index in `points`, and what the way is made of */
  segments: [number, number, SurfaceGroup][];
  /** Index in `points` of each point asked for */
  waypoints: number[];
  /** Percent on the preferred ways; null when none are, or nothing is known */
  preferredShare: number | null;
  mismatches: RouteMismatch[];
}

export interface RoutePlanDto {
  /** Best match first; a single one through given points */
  routes: PlannedRouteDto[];
  /** How many were compared */
  compared: number;
  /** Set when a limit of the service kept some from being compared */
  limited: { asked: number; by: RoutingLimit } | null;
  /** Suggests other loops */
  nextSeed: number;
}

export const snapPointDtoSchema = z
  .object({ point: positionSchema, trail: z.boolean().default(false) })
  .strict();
export type SnapPointDto = z.infer<typeof snapPointDtoSchema>;

export interface SnappedPointDto {
  /** Null when there is no way within `radius` */
  point: RoutePosition | null;
  /** Metres it moved */
  distance: number;
  /** Metres */
  radius: number;
}

export const searchPlacesQuerySchema = z.object({
  text: z.string().trim().min(2).max(200),
});
export type SearchPlacesQuery = z.infer<typeof searchPlacesQuerySchema>;

export interface PlaceDto {
  label: string;
  point: RoutePosition;
}

/** A planned route to keep in the library */
export const createPlannedCoachRouteDtoSchema = z
  .object({
    name: z.string().trim().min(1).max(COACH_ROUTE_NAME_MAX_LENGTH),
    points: z.array(routePointSchema).min(2).max(MAX_PLANNED_POINTS),
    /** The route it is a changed copy of, whose source stays named */
    basedOn: z
      .union([
        /** Event of a session with a route */
        z.object({ eventId: z.number().int().positive() }).strict(),
        z.object({ coachRouteId: z.number().int().positive() }).strict(),
      ])
      .optional(),
  })
  .strict();
export type CreatePlannedCoachRouteDto = z.infer<
  typeof createPlannedCoachRouteDtoSchema
>;
export type RouteBasis = NonNullable<CreatePlannedCoachRouteDto['basedOn']>;
