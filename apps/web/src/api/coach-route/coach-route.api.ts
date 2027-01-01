import client, { routes } from '@/utils/axios';

import type {
  CoachRouteDetailsDto,
  CoachRouteDto,
  CreateCoachRouteFromRunDto,
  RouteSport,
  UpdateCoachRouteDto,
} from '@openathlete/shared';

export class CoachRouteAPI {
  static async list(): Promise<CoachRouteDto[]> {
    const res = await client.get(routes.coachRoute.all);
    return res.data;
  }

  static async get(id: number): Promise<CoachRouteDetailsDto> {
    const res = await client.get(routes.coachRoute.one(id));
    return res.data;
  }

  static async upload({
    file,
    sport,
  }: {
    file: File;
    sport: RouteSport;
  }): Promise<CoachRouteDto> {
    const body = new FormData();
    // Fields first: multer reads the parts in order
    body.append('sport', sport);
    body.append('file', file);
    const res = await client.post(routes.coachRoute.gpx, body);
    return res.data;
  }

  static async createFromRun(
    body: CreateCoachRouteFromRunDto,
  ): Promise<CoachRouteDto> {
    const res = await client.post(routes.coachRoute.run, body);
    return res.data;
  }

  static async update({
    id,
    body,
  }: {
    id: number;
    body: UpdateCoachRouteDto;
  }): Promise<void> {
    await client.patch(routes.coachRoute.one(id), body);
  }

  static async remove(id: number): Promise<void> {
    await client.delete(routes.coachRoute.one(id));
  }
}
