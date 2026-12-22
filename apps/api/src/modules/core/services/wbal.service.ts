import { Injectable } from '@nestjs/common';

import { SportType } from '@openathlete/database';
import {
  type BestRecordDto,
  METRIC_TYPE,
  RECORD_TYPE,
  SPORT_TYPE,
  type WbalParameters,
  estimateWbalParameters,
} from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { RecordService } from './record.service';

/** How far back to look for sustained best efforts (enough 5–20 min efforts). */
const RECORD_WINDOW_YEARS = 3;

/**
 * Source of CP and W' for the native W'bal.
 *
 * Two sources, manual override first (decision D2 — auto + manual override):
 *  1. Manual override: the athlete's latest CRITICAL_POWER_CYCLING and
 *     W_PRIME_CYCLING metric values. Each wins independently over the estimate,
 *     so an athlete can pin W' while leaving CP auto-estimated (or pin both).
 *  2. Auto-estimation: Monod-Scherrer fit (`criticalFit`) over the athlete's
 *     combined outdoor (CYCLING) + indoor (VIRTUAL_RIDE) best sustained efforts
 *     (5–20 min window — see `estimateWbalParameters`). A single source would
 *     underestimate the sustained bests (outdoor alone breaks CP).
 *
 * Returns null when a value can't be determined from either source (no pin AND
 * not enough sustained efforts) — the caller then skips the W'bal channel.
 */
@Injectable()
export class WbalService {
  constructor(
    private readonly records: RecordService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Resolves CP and W' for an athlete's W'bal.
   *
   * A manually-entered metric wins per value; auto-estimation fills any gap.
   * `athleteId` is the activity owner; `user` carries the read authorization
   * checked by the records service.
   */
  async getParameters(
    user: AuthUser,
    athleteId: number,
  ): Promise<WbalParameters | null> {
    const [manualCp, manualWPrime] = await Promise.all([
      this.latestMetric(athleteId, METRIC_TYPE.CRITICAL_POWER_CYCLING),
      this.latestMetric(athleteId, METRIC_TYPE.W_PRIME_CYCLING),
    ]);

    // Both pinned — no estimation needed.
    if (manualCp !== null && manualWPrime !== null) {
      return { cp: manualCp, wPrime: manualWPrime, margin: 0, efforts: 0 };
    }

    // Auto-estimation fills the gaps (or everything).
    const auto = await this.estimateFromRecords(user, athleteId);
    const cp = manualCp ?? auto?.cp ?? null;
    const wPrime = manualWPrime ?? auto?.wPrime ?? null;
    if (cp === null || wPrime === null) return null;

    return {
      cp,
      wPrime,
      margin: auto?.margin ?? 0,
      efforts: auto?.efforts ?? 0,
    };
  }

  /**
   * Latest dated value of a metric for the athlete, or null when never entered.
   * Backs the manual W'bal override (D2).
   */
  private async latestMetric(
    athleteId: number,
    type: METRIC_TYPE,
  ): Promise<number | null> {
    const metric = await this.prisma.athleteMetric.findFirst({
      where: { athleteId, type },
      orderBy: { date: 'desc' },
      select: { value: true },
    });
    // Guard a nonsensical pin (<= 0): fall back to auto-estimation rather than
    // feeding wbalStream an invalid CP/W' (which would throw and drop the curve).
    return metric !== null && metric.value > 0 ? metric.value : null;
  }

  /**
   * Auto CP/W' from the athlete's combined CYCLING + VIRTUAL_RIDE best efforts.
   * Neither sport alone is enough: outdoor-only breaks CP, indoor-only misses
   * the short sprints. Best-of-both gives the sustained-effort curve the fit
   * needs.
   */
  private async estimateFromRecords(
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
    return estimateWbalParameters(
      this.mergeBestPerDuration([...cycling, ...virtual]),
      SPORT_TYPE.CYCLING,
    );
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
