import client, { routes } from '@/utils/axios';

import type {
  PlaceDto,
  PlanRouteInput,
  RouteBasis,
  RoutePlanDto,
  RoutePoint,
  RoutePosition,
  SnapPointDto,
  SnappedPointDto,
} from '@openathlete/shared';

import { CoachRouteAPI } from '../coach-route';
import { TrainingRouteAPI } from '../training-route';

export class RoutePlanAPI {
  static async plan(body: PlanRouteInput): Promise<RoutePlanDto> {
    const res = await client.post(routes.routePlan.root, body);
    return res.data;
  }

  /** An existing route as the planner shows it; costs the user no request */
  static async open(basedOn: RouteBasis): Promise<RoutePlanDto> {
    const route =
      'eventId' in basedOn
        ? await TrainingRouteAPI.getRoute(basedOn.eventId)
        : await CoachRouteAPI.get(basedOn.coachRouteId);
    if (!route) throw new Error('The session has no route any more');
    const { points } = route;
    const at = ([lat, lon]: RoutePoint): RoutePosition => [lat, lon];
    return RoutePlanAPI.plan({
      points: [at(points[0]), at(points[points.length - 1])],
      kept: [{ points }],
    });
  }

  static async snap(body: SnapPointDto): Promise<SnappedPointDto> {
    const res = await client.post(routes.routePlan.snap, body);
    return res.data;
  }

  static async places(text: string): Promise<PlaceDto[]> {
    const res = await client.get(routes.routePlan.places, { params: { text } });
    return res.data;
  }
}
