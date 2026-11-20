import client, { routes } from '@/utils/axios';

import type {
  WorldBadgeDto,
  WorldBadgeResult,
  WorldCreditResult,
  WorldEffortDto,
  WorldEffortResult,
  WorldLeaderboard,
  WorldProgress,
} from '@openathlete/shared';

/** OpenAthlete World's progress: Sparks, the shop, badges, leaderboards */
export class WorldAPI {
  static async progress(): Promise<WorldProgress> {
    return (await client.get(routes.world.progress)).data;
  }

  static async start(wearing: string[]): Promise<WorldProgress> {
    return (await client.post(routes.world.start, { wearing })).data;
  }

  static async credit(sparks: number): Promise<WorldCreditResult> {
    return (await client.post(routes.world.sparks, { sparks })).data;
  }

  static async leaderboards(segmentIds: string[]): Promise<WorldLeaderboard[]> {
    if (!segmentIds.length) return [];
    return (
      await client.get(routes.world.leaderboards, {
        params: { segmentIds: segmentIds.join(',') },
      })
    ).data;
  }

  static async effort(effort: WorldEffortDto): Promise<WorldEffortResult> {
    return (await client.post(routes.world.efforts, effort)).data;
  }

  static async badge(badge: WorldBadgeDto): Promise<WorldBadgeResult> {
    return (await client.post(routes.world.badges, badge)).data;
  }

  static async purchase(itemId: string): Promise<WorldProgress> {
    return (await client.post(routes.world.purchase, { itemId })).data;
  }
}
