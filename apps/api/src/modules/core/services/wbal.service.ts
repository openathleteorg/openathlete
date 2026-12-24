import { Injectable } from '@nestjs/common';

import { METRIC_TYPE, type WbalParameters } from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/**
 * Source of CP and W' for the native W'bal.
 *
 * Values come exclusively from the metrics the athlete entered:
 * CRITICAL_POWER_CYCLING and W_PRIME_CYCLING. The W'bal channel is produced
 * only when BOTH are present — there is no auto-estimation from records
 * (review point 2): an athlete who has not entered both simply gets no W'bal
 * curve, rather than a curve derived from a loose 5–20 min fit.
 */
@Injectable()
export class WbalService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Resolves the CP and W' for an athlete's W'bal.
   *
   * Returns the entered CRITICAL_POWER_CYCLING and W_PRIME_CYCLING, or null when
   * either is missing or invalid (<= 0) — the caller then skips the W'bal
   * channel. `athleteId` is the activity owner.
   */
  async getParameters(athleteId: number): Promise<WbalParameters | null> {
    const [cp, wPrime] = await Promise.all([
      this.latestMetric(athleteId, METRIC_TYPE.CRITICAL_POWER_CYCLING),
      this.latestMetric(athleteId, METRIC_TYPE.W_PRIME_CYCLING),
    ]);
    if (cp === null || wPrime === null) return null;
    return { cp, wPrime };
  }

  /**
   * Latest dated value of a metric for the athlete, or null when never entered
   * (or nonsensical, <= 0 — so we never feed wbalStream an invalid CP/W').
   * Backs the manual W'bal override.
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
    return metric !== null && metric.value > 0 ? metric.value : null;
  }
}
