import client from '@/utils/axios';

import {
  CreateMenstrualPeriodDto,
  MenstrualCycleDto,
  MenstrualDayLogDto,
  MenstrualPeriodDto,
  MenstrualSettingsDto,
  MenstrualShareDto,
  SaveMenstrualDayLogDto,
  UpdateMenstrualPeriodDto,
  UpdateMenstrualSettingsDto,
} from '@openathlete/shared';

/** The paths live here: few files may touch this data, and a test lists them */
const ROOT = '/menstrual-cycle';
const ROUTES = {
  settings: `${ROOT}/settings`,
  periods: `${ROOT}/periods`,
  period: (id: number) => `${ROOT}/periods/${id}`,
  days: `${ROOT}/days`,
  day: (id: number) => `${ROOT}/days/${id}`,
  shares: `${ROOT}/shares`,
  share: (coachUserId: number) => `${ROOT}/shares/${coachUserId}`,
};

export class MenstrualCycleAPI {
  static async getSettings(): Promise<MenstrualSettingsDto> {
    const res = await client.get(ROUTES.settings);
    return res.data;
  }

  static async updateSettings(
    body: UpdateMenstrualSettingsDto,
  ): Promise<MenstrualSettingsDto> {
    const res = await client.patch(ROUTES.settings, body);
    return res.data;
  }

  /** Every period, and what was noted on `day` (YYYY-MM-DD) */
  static async getCycle(day: string): Promise<MenstrualCycleDto> {
    const res = await client.get(ROOT, { params: { from: day, to: day } });
    return res.data;
  }

  static async createPeriod(
    body: CreateMenstrualPeriodDto,
  ): Promise<MenstrualPeriodDto> {
    const res = await client.post(ROUTES.periods, body);
    return res.data;
  }

  static async updatePeriod({
    menstrualPeriodId,
    ...body
  }: UpdateMenstrualPeriodDto & {
    menstrualPeriodId: number;
  }): Promise<MenstrualPeriodDto> {
    const res = await client.patch(ROUTES.period(menstrualPeriodId), body);
    return res.data;
  }

  static async deletePeriod(menstrualPeriodId: number): Promise<void> {
    await client.delete(ROUTES.period(menstrualPeriodId));
  }

  static async saveDayLog(
    body: SaveMenstrualDayLogDto,
  ): Promise<MenstrualDayLogDto> {
    const res = await client.put(ROUTES.days, body);
    return res.data;
  }

  static async deleteDayLog(menstrualDayLogId: number): Promise<void> {
    await client.delete(ROUTES.day(menstrualDayLogId));
  }

  static async getShares(): Promise<MenstrualShareDto[]> {
    const res = await client.get(ROUTES.shares);
    return res.data;
  }

  static async unshare(coachUserId: number): Promise<MenstrualShareDto[]> {
    const res = await client.delete(ROUTES.share(coachUserId));
    return res.data;
  }

  static async deleteAll(): Promise<void> {
    await client.delete(ROOT);
  }
}
