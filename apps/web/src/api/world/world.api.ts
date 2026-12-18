import client, { routes } from '@/utils/axios';

import type {
  WorldBadgeDto,
  WorldBadgeResult,
  WorldCreditDto,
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

  /** The name shown to the other riders; null for the default */
  static async rename(nickname: string | null): Promise<WorldProgress> {
    return (await client.post(routes.world.name, { nickname })).data;
  }

  /** The Sparks earned, and what was ridden for them since the last */
  static async credit(credit: WorldCreditDto): Promise<WorldCreditResult> {
    return (await client.post(routes.world.sparks, credit)).data;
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

  /** Queues the ride's FIT file for the rider's own Strava */
  static async sendToStrava(file: File, name: string): Promise<void> {
    const body = new FormData();
    body.append('file', file);
    body.append('name', name);
    await client.post(routes.world.strava, body);
  }

  static async badge(badge: WorldBadgeDto): Promise<WorldBadgeResult> {
    return (await client.post(routes.world.badges, badge)).data;
  }

  static async purchase(itemId: string): Promise<WorldProgress> {
    return (await client.post(routes.world.purchase, { itemId })).data;
  }
}
