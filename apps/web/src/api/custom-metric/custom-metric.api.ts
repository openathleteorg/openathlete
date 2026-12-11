import client, { routes } from '@/utils/axios';

import {
  AthleteCustomMetricDto,
  CreateCustomMetricDto,
  CustomMetricDto,
  SaveCustomMetricValueDto,
  UpdateCustomMetricDto,
} from '@openathlete/shared';

export class CustomMetricAPI {
  static async list(): Promise<CustomMetricDto[]> {
    return (await client.get(routes.customMetric.list)).data;
  }

  static async create(body: CreateCustomMetricDto): Promise<CustomMetricDto> {
    return (await client.post(routes.customMetric.list, body)).data;
  }

  static async update(
    customMetricId: number,
    body: UpdateCustomMetricDto,
  ): Promise<void> {
    await client.patch(routes.customMetric.one(customMetricId), body);
  }

  static async remove(customMetricId: number): Promise<void> {
    await client.delete(routes.customMetric.one(customMetricId));
  }

  static async saveValue(
    customMetricId: number,
    athleteId: number,
    body: SaveCustomMetricValueDto,
  ): Promise<void> {
    await client.put(
      routes.customMetric.value(customMetricId, athleteId),
      body,
    );
  }

  static async listOwn(): Promise<AthleteCustomMetricDto[]> {
    return (await client.get(routes.customMetric.own)).data;
  }

  static async saveOwnValue(
    customMetricId: number,
    body: SaveCustomMetricValueDto,
  ): Promise<void> {
    await client.put(routes.customMetric.ownValue(customMetricId), body);
  }

  static async deleteOwnValue(
    customMetricId: number,
    date: string,
  ): Promise<void> {
    await client.delete(routes.customMetric.ownValueOn(customMetricId, date));
  }
}
