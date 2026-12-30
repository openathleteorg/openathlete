import client, { routes } from '@/utils/axios';

import {
  ConnectorProvider,
  CreateMetricDto,
  HeartRateSuggestionDto,
  METRIC_TYPE,
  SleepNightResponse,
  UpdateMetricDto,
} from '@openathlete/shared';

export interface AthleteMetric {
  athleteMetricId: number;
  type: METRIC_TYPE;
  date: string;
  value: number;
  notes: string | null;
  /** Provider the value was imported from; null when entered by hand */
  source: ConnectorProvider | null;
  athleteId: number;
  createdAt: string;
  updatedAt: string;
}

export class MetricAPI {
  static async getMetrics(
    type?: METRIC_TYPE,
    athleteId?: number,
    from?: string,
  ): Promise<AthleteMetric[]> {
    const res = await client.get(routes.metric.getMetrics, {
      params: {
        ...(type && { type }),
        ...(athleteId && { athleteId }),
        ...(from && { from }),
      },
    });
    return res.data;
  }

  static async getLatestMetrics(
    athleteId?: number,
  ): Promise<Record<string, AthleteMetric>> {
    const res = await client.get(routes.metric.getLatestMetrics, {
      params: athleteId ? { athleteId } : undefined,
    });
    return res.data;
  }

  static async getRecentlyUpdatedMetrics(
    athleteId?: number,
  ): Promise<AthleteMetric[]> {
    const res = await client.get(routes.metric.getRecentlyUpdatedMetrics, {
      params: athleteId ? { athleteId } : undefined,
    });
    return res.data;
  }

  /** The night of `date` (the latest without one) and the dates around it */
  static async getSleepNight(
    athleteId?: number,
    date?: string,
  ): Promise<SleepNightResponse> {
    const res = await client.get(routes.metric.sleepNight, {
      params: { ...(athleteId && { athleteId }), ...(date && { date }) },
    });
    return res.data;
  }

  /** A max heart rate read from the sessions, for the athlete to confirm */
  static async heartRateSuggestion(
    athleteId?: number,
  ): Promise<HeartRateSuggestionDto> {
    const res = await client.get(routes.metric.heartRateSuggestion, {
      params: athleteId ? { athleteId } : undefined,
    });
    return res.data;
  }

  static async getMetricHistory(
    type: METRIC_TYPE,
    athleteId?: number,
  ): Promise<AthleteMetric[]> {
    const res = await client.get(routes.metric.getMetricHistory(type), {
      params: athleteId ? { athleteId } : undefined,
    });
    return res.data;
  }

  static async calculateMetric(
    type: METRIC_TYPE,
    athleteId?: number,
  ): Promise<number | null> {
    const res = await client.get(routes.metric.calculateMetric(type), {
      params: athleteId ? { athleteId } : undefined,
    });
    return res.data;
  }

  static async createMetric(
    body: CreateMetricDto,
    athleteId?: number,
  ): Promise<AthleteMetric> {
    const res = await client.post(routes.metric.createMetric, body, {
      params: {
        ...(athleteId && { athleteId }),
      },
    });
    return res.data;
  }

  static async updateMetric({
    id,
    body,
    athleteId,
  }: {
    id: number;
    body: UpdateMetricDto;
    athleteId?: number;
  }): Promise<AthleteMetric> {
    const res = await client.patch(routes.metric.updateMetric(id), body, {
      params: {
        ...(athleteId && { athleteId }),
      },
    });
    return res.data;
  }

  static async deleteMetric(id: number, athleteId?: number): Promise<void> {
    await client.delete(routes.metric.deleteMetric(id), {
      params: {
        ...(athleteId && { athleteId }),
      },
    });
  }
}
