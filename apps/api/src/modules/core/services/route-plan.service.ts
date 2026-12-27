import { Injectable, UnprocessableEntityException } from '@nestjs/common';

import {
  LOOPS_COMPARED,
  LOOP_SUGGESTIONS,
  type PlaceDto,
  type PlanRouteDto,
  ROUTING_ERROR,
  type RoutePlanDto,
  type RoutePoint,
  type RoutePosition,
  type RouteSurface,
  type SearchPlacesQuery,
  type SnapPointDto,
  type SnappedPointDto,
} from '@openathlete/shared';

import {
  type OrsFeature,
  type Way,
  followPoints,
  joinWays,
  levelWith,
  measureRoute,
  rankLoops,
  readRoute,
  readSurfaces,
  readWay,
  routeLength,
} from '../helpers/planned-route';
import { RoutingServiceService } from './routing-service.service';

const ROUTING_PATH = '/openrouteservice/v2';
const SNAP_RADIUS = 300;
const MAX_PLACES = 5;
/** Between 0 and 1: clearly greener or quieter, without long detours */
const PREFERENCE = 0.8;

const profileOf = (trail: boolean) => (trail ? 'foot-hiking' : 'foot-walking');

/** The service writes longitude first, the app latitude */
const flip = ([first, second]: number[]): [number, number] => [second, first];

const isPosition = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.length >= 2 &&
  value.slice(0, 2).every((part) => Number.isFinite(part));

/** The way in each answer that has one */
const featuresOf = (answers: unknown[]) =>
  (answers as { features?: OrsFeature[] }[])
    .flatMap(({ features }) => features?.slice(0, 1) ?? [])
    .filter(({ geometry }) => geometry?.coordinates?.length > 1);

/** Plans routes with openrouteservice, on the key of whoever asks */
@Injectable()
export class RoutePlanService {
  constructor(private readonly routing: RoutingServiceService) {}

  /** Loops from one point, or the way through several in their order */
  async plan(userId: number, wanted: PlanRouteDto): Promise<RoutePlanDto> {
    if (wanted.kept) return this.change(userId, wanted, wanted.kept);
    const loop = wanted.points.length === 1;
    const picky =
      wanted.surfaces.length > 0 ||
      wanted.terrain !== 'any' ||
      wanted.minAscent !== undefined ||
      wanted.maxAscent !== undefined ||
      wanted.maxGrade !== undefined;
    const count = !loop ? 1 : picky ? LOOPS_COMPARED : LOOP_SUGGESTIONS;
    const requests = Array.from({ length: count }, (_, i) =>
      this.directions(
        wanted,
        wanted.points,
        loop && {
          round_trip: {
            length: wanted.distance,
            points: 5,
            seed: wanted.seed + i,
          },
        },
      ),
    );

    const { data, limit } = await this.routing.ask(
      userId,
      'directions',
      requests,
    );
    const routes = featuresOf(data).map((feature) =>
      readRoute(feature, wanted),
    );
    if (!routes.length) {
      throw new UnprocessableEntityException(ROUTING_ERROR.noWay);
    }
    return {
      routes: loop
        ? rankLoops(routes, wanted).slice(0, LOOP_SUGGESTIONS)
        : [routes[0].route],
      compared: routes.length,
      limited: limit && { asked: count, by: limit },
      nextSeed: wanted.seed + count,
    };
  }

  /**
   * New ways only where the route is not kept, one request for each stretch
   * of them. With everything kept it is measured, which costs nothing.
   */
  private async change(
    userId: number,
    wanted: PlanRouteDto,
    kept: NonNullable<PlanRouteDto['kept']>,
  ): Promise<RoutePlanDto> {
    /** The points of each stretch to plan */
    const stretches: RoutePosition[][] = [];
    /** The parts in order; a stretch is null until it is planned */
    const parts: (Way | null)[] = [];
    kept.forEach((leg, i) => {
      if (leg) {
        parts.push({ ...leg, waypoints: [0, leg.points.length - 1] });
      } else if (i && !kept[i - 1]) {
        stretches.at(-1)!.push(wanted.points[i + 1]);
      } else {
        stretches.push([wanted.points[i], wanted.points[i + 1]]);
        parts.push(null);
      }
    });

    if (stretches.length) {
      const { data } = await this.routing.ask(
        userId,
        'directions',
        stretches.map((points) => this.directions(wanted, points)),
        { every: true },
      );
      const features = featuresOf(data);
      if (features.length < stretches.length) {
        throw new UnprocessableEntityException(ROUTING_ERROR.noWay);
      }
      parts.forEach((part, i) => {
        if (part) return;
        const way = readWay(features.shift()!);
        parts[i] = {
          ...way,
          points: levelWith(
            way.points,
            parts[i - 1]?.points.at(-1)?.[2],
            parts[i + 1]?.points[0][2],
          ),
        };
      });
    } else {
      await this.routing.requireKey(userId);
    }
    const way = joinWays(parts.flatMap((part) => part ?? []));
    return {
      routes: [measureRoute(way, wanted).route],
      compared: 1,
      limited: null,
      nextSeed: wanted.seed,
    };
  }

  /**
   * What an existing way runs on, in one request: the service follows it and
   * says so. Empty when it finds no way there, or only another one.
   */
  async surfaces(
    userId: number,
    points: RoutePoint[],
  ): Promise<RouteSurface[]> {
    try {
      const { data } = await this.routing.ask(userId, 'directions', [
        {
          method: 'POST',
          // Hiking, for the paths a runner takes as well
          url: `${ROUTING_PATH}/directions/${profileOf(true)}/geojson`,
          data: {
            coordinates: followPoints(points).map(flip),
            // Not the nicest way between two points: the one that was run
            preference: 'shortest',
            instructions: false,
            extra_info: ['surface'],
          },
        },
      ]);
      const [feature] = featuresOf(data);
      return feature ? readSurfaces(feature, routeLength(points)) : [];
    } catch (error) {
      if (error instanceof UnprocessableEntityException) return [];
      throw error;
    }
  }

  private directions(
    { trail, green, quiet }: PlanRouteDto,
    points: RoutePosition[],
    options: object | false = false,
  ) {
    const weightings = {
      ...(green && { green: PREFERENCE }),
      ...(quiet && { quiet: PREFERENCE }),
    };
    return {
      method: 'POST',
      url: `${ROUTING_PATH}/directions/${profileOf(trail)}/geojson`,
      data: {
        coordinates: points.map(flip),
        elevation: true,
        instructions: false,
        extra_info: ['surface'],
        options: {
          avoid_features: ['ferries', 'fords', 'steps'],
          ...(Object.keys(weightings).length && {
            profile_params: { weightings },
          }),
          ...options,
        },
      },
    };
  }

  /** The nearest way a point on the map can be put on */
  async snap(
    userId: number,
    { point, trail }: SnapPointDto,
  ): Promise<SnappedPointDto> {
    const { data } = await this.routing.ask(userId, 'snapping', [
      {
        method: 'POST',
        url: `${ROUTING_PATH}/snap/${profileOf(trail)}/json`,
        data: { locations: [flip(point)], radius: SNAP_RADIUS },
      },
    ]);
    const [answer] = data as {
      locations?: ({ location: number[]; snapped_distance?: number } | null)[];
    }[];
    const hit = answer?.locations?.[0];
    return {
      point: isPosition(hit?.location) ? flip(hit.location) : null,
      distance: hit?.snapped_distance ?? 0,
      radius: SNAP_RADIUS,
    };
  }

  async places(
    userId: number,
    { text }: SearchPlacesQuery,
  ): Promise<PlaceDto[]> {
    const { data } = await this.routing.ask(userId, 'geocoding', [
      {
        method: 'GET',
        url: '/pelias/v1/search',
        params: { text, size: MAX_PLACES },
      },
    ]);
    const [answer] = data as {
      features?: {
        geometry?: { coordinates?: number[] };
        properties?: { label?: string };
      }[];
    }[];
    return (answer?.features ?? []).flatMap(({ geometry, properties }) => {
      const at = geometry?.coordinates;
      if (!isPosition(at)) return [];
      const point: RoutePosition = flip(at);
      return [{ label: properties?.label ?? text, point }];
    });
  }
}
