import { Injectable } from '@nestjs/common';

import { SportType } from '@openathlete/database';
import {
  type BestRecordDto,
  RECORD_TYPE,
  SPORT_TYPE,
  type WbalParameters,
  estimateWbalParameters,
} from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { RecordService } from './record.service';

/** How far back to look for sustained best efforts (enough 5–20 min efforts). */
const RECORD_WINDOW_YEARS = 3;

/**
 * W'bal parameters (CP, W') and the on-the-fly curve.
 *
 * CP/W' are estimated from the athlete's combined best efforts — outdoor
 * (CYCLING) and indoor (VIRTUAL_RIDE) — over the sustained window (5–20 min),
 * via `estimateWbalParameters`. A single source would underestimate the
 * sustained bests (outdoor alone breaks CP). Returns null when there are not
 * enough sustained efforts; callers then skip the W'bal or fall back to a
 * manual override.
 */
@Injectable()
export class WbalService {
  constructor(private readonly records: RecordService) {}

  /**
   * Estimates CP and W' for the W'bal from the athlete's combined
   * outdoor+indoor best efforts. `athleteId` is the activity owner; `user`
   * carries the read authorization checked by the records service.
   */
  async getParameters(
    user: AuthUser,
    athleteId: number,
  ): Promise<WbalParameters | null> {
    const to = new Date();
    const from = new Date(
      to.getTime() - RECORD_WINDOW_YEARS * 365 * 24 * 60 * 60 * 1000,
    );
    const [cycling, virtual] = await Promise.all([
      this.records.getRecords(user, {
        athleteId,
        sport: SPORT_TYPE.CYCLING as unknown as SportType,
        from,
        to,
      }),
      this.records.getRecords(user, {
        athleteId,
        sport: SPORT_TYPE.VIRTUAL_RIDE as unknown as SportType,
        from,
        to,
      }),
    ]);
    const combined = this.mergeBestPerDuration([...cycling, ...virtual]);
    return estimateWbalParameters(combined, SPORT_TYPE.CYCLING);
  }

  /**
   * Keeps, for each power duration, the highest watts — the best of outdoor
   * vs indoor. Records of different sports never compare on their own.
   */
  private mergeBestPerDuration(records: BestRecordDto[]): BestRecordDto[] {
    const best = new Map<number, BestRecordDto>();
    for (const record of records) {
      if (record.type !== RECORD_TYPE.POWER || record.duration === null) {
        continue;
      }
      const current = best.get(record.duration);
      if (!current || record.value > current.value) {
        best.set(record.duration, record);
      }
    }
    return [...best.values()];
  }
}