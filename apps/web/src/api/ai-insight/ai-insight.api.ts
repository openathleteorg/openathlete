import client, { routes } from '@/utils/axios';

import {
  AiInsightDto,
  LookupAiInsightQuery,
  RequestAiInsightDto,
} from '@openathlete/shared';

export class AiInsightAPI {
  /** The kept insight, or a new one being written in the background */
  static async request(body: RequestAiInsightDto): Promise<AiInsightDto> {
    const res = await client.post<AiInsightDto>(
      routes.aiInsights.request,
      body,
    );
    return res.data;
  }

  /** The insight kept for a subject, without asking for one */
  static async lookup(
    params: LookupAiInsightQuery,
  ): Promise<AiInsightDto | null> {
    const res = await client.get<AiInsightDto | null>(
      routes.aiInsights.lookup,
      { params },
    );
    // An empty body is "none"
    return res.data || null;
  }

  static async get(aiInsightId: number): Promise<AiInsightDto> {
    const res = await client.get<AiInsightDto>(
      routes.aiInsights.get(aiInsightId),
    );
    return res.data;
  }
}
