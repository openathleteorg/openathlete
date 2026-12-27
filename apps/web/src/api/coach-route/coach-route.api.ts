import client, { routes } from '@/utils/axios';

import type {
  CoachRouteDetailsDto,
  CoachRouteDto,
  CreateCoachRouteFromRunDto,
  CreatePlannedCoachRouteDto,
  RenameCoachRouteDto,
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

  static async upload(file: File): Promise<CoachRouteDto> {
    const body = new FormData();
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

  static async createPlanned(
    body: CreatePlannedCoachRouteDto,
  ): Promise<CoachRouteDto> {
    const res = await client.post(routes.coachRoute.planned, body);
    return res.data;
  }

  static async rename({
    id,
    body,
  }: {
    id: number;
    body: RenameCoachRouteDto;
  }): Promise<void> {
    await client.patch(routes.coachRoute.one(id), body);
  }

  static async remove(id: number): Promise<void> {
    await client.delete(routes.coachRoute.one(id));
  }
}
