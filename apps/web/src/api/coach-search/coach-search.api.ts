import client, { routes } from '@/utils/axios';

import { CoachSearchRequest, CoachSearchRequestDto } from '@openathlete/shared';

export class CoachSearchAPI {
  static async get(): Promise<CoachSearchRequest | null> {
    const res = await client.get(routes.coachSearch);
    // The API answers an empty body when nothing was sent
    return res.data || null;
  }

  static async submit(dto: CoachSearchRequestDto): Promise<CoachSearchRequest> {
    const res = await client.put(routes.coachSearch, dto);
    return res.data;
  }
}
