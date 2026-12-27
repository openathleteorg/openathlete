import client, { routes } from '@/utils/axios';

import type {
  RouteCandidatesDto,
  RouteCandidatesQuery,
  RouteSurface,
  SetTrainingRouteDto,
  TrainingRouteDto,
} from '@openathlete/shared';

export type RouteFilters = Omit<RouteCandidatesQuery, 'cursor'>;

/** Whose runs: a saved session's athlete, an athlete, or else the user */
export type RunOwner = { eventId?: number; athleteId?: number };

export class TrainingRouteAPI {
  static async getRoute(eventId: number): Promise<TrainingRouteDto | null> {
    const res = await client.get(routes.event.route(eventId));
    return res.data.route;
  }

  /** Looked up on the user's own key the first time, then kept */
  static async getSurfaces(eventId: number): Promise<RouteSurface[]> {
    const res = await client.post(routes.event.routeSurfaces(eventId));
    return res.data.surfaces;
  }

  /** The route, as a GPX file */
  static async getRouteGpx(eventId: number): Promise<Blob> {
    const res = await client.get(routes.event.routeGpx(eventId), {
      responseType: 'blob',
    });
    return res.data;
  }

  /** The runs of the session's athlete, or of one before it is saved */
  static async getCandidates(
    { eventId, athleteId }: RunOwner,
    filters: RouteFilters,
    cursor?: number,
  ): Promise<RouteCandidatesDto> {
    const res = await client.get(
      eventId === undefined
        ? routes.coachRoute.runs
        : routes.event.routeCandidates(eventId),
      { params: { ...filters, athleteId, cursor } },
    );
    return res.data;
  }

  static async setRoute({
    eventId,
    body,
  }: {
    eventId: number;
    body: SetTrainingRouteDto;
  }): Promise<TrainingRouteDto> {
    const res = await client.put(routes.event.route(eventId), body);
    return res.data.route;
  }

  static async removeRoute(eventId: number): Promise<void> {
    await client.delete(routes.event.route(eventId));
  }
}
