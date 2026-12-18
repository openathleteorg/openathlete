import client, { routes } from '@/utils/axios';

import {
  CreateTemporaryPlanDto,
  ImportPlanDto,
  ImportPlanResultDto,
  SEOPlanData,
} from '@openathlete/shared';

export class SeoPlanAPI {
  /**
   * Get a temporary training plan by token
   * Public endpoint, no authentication required
   */
  static async getTemporaryPlan(token: string): Promise<SEOPlanData> {
    const res = await client.get<SEOPlanData>(routes.seoPlan.getPlan(token));
    return res.data;
  }

  /**
   * Create a temporary training plan
   * Returns a unique token that can be used to retrieve and import the plan
   * Plans expire after 7 days
   */
  static async createTemporaryPlan(
    planData: CreateTemporaryPlanDto['planData'],
  ): Promise<{ token: string }> {
    const res = await client.post<{ token: string }>(routes.seoPlan.create, {
      planData,
    } satisfies CreateTemporaryPlanDto);
    return res.data;
  }

  /**
   * Import a temporary training plan into the user's calendar, or their athletes'
   * Creates a TrainingPlan with all cycles, weeks, and events
   * Marks the temporary plan as imported
   */
  static async importPlan(data: ImportPlanDto): Promise<ImportPlanResultDto> {
    // The token is in the URL
    const res = await client.post<ImportPlanResultDto>(
      routes.seoPlan.import(data.planToken),
      {
        startDate: data.startDate,
        athleteIds: data.athleteIds,
      },
    );
    return res.data;
  }
}
