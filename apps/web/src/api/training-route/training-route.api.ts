import client, { routes } from '@/utils/axios';

import type {
  RouteCandidatesDto,
  RouteCandidatesQuery,
  TrainingRouteDto,
} from '@openathlete/shared';

export type RouteFilters = Omit<RouteCandidatesQuery, 'cursor'>;

export class TrainingRouteAPI {
  static async getRoute(eventId: number): Promise<TrainingRouteDto | null> {
    const res = await client.get(routes.event.route(eventId));
    return res.data.route;
  }

  /** The route, as a GPX file */
  static async getRouteGpx(eventId: number): Promise<Blob> {
    const res = await client.get(routes.event.routeGpx(eventId), {
      responseType: 'blob',
    });
    return res.data;
  }

  static async getCandidates(
    eventId: number,
    filters: RouteFilters,
    cursor?: number,
  ): Promise<RouteCandidatesDto> {
    const res = await client.get(routes.event.routeCandidates(eventId), {
      params: { ...filters, cursor },
    });
    return res.data;
  }

  static async setRoute({
    eventId,
    activityEventId,
  }: {
    eventId: number;
    activityEventId: number;
  }): Promise<TrainingRouteDto> {
    const res = await client.put(routes.event.route(eventId), {
      activityEventId,
    });
    return res.data.route;
  }

  static async removeRoute(eventId: number): Promise<void> {
    await client.delete(routes.event.route(eventId));
  }
}
