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
 *
 * W_PRIME_CYCLING is entered and stored in kJ, matching the chart's display;
 * the model works in joules, so getParameters converts the reserve (review
 * non-blocking 2).
 */
@Injectable()
export class WbalService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Resolves the CP and W' for an athlete's W'bal, as of a given date.
   *
   * Returns the entered CRITICAL_POWER_CYCLING and W_PRIME_CYCLING that were in
   * effect on `asOfDate` (the event/activity start), or null when either was
   * missing or invalid (<= 0) on that date — the caller then skips the W'bal
   * channel. Filtering by date (review point 3) means a CP entered today does
   * not redraw last year's rides: each activity uses the parameters that were
   * current when it happened. `athleteId` is the activity owner.
   */
  async getParameters(
    athleteId: number,
    asOfDate: Date,
  ): Promise<WbalParameters | null> {
    const [cp, wPrime] = await Promise.all([
      this.latestMetric(
        athleteId,
        METRIC_TYPE.CRITICAL_POWER_CYCLING,
        asOfDate,
      ),
      this.latestMetric(athleteId, METRIC_TYPE.W_PRIME_CYCLING, asOfDate),
    ]);
    if (cp === null || wPrime === null) return null;
    // W' is stored in kJ; the model works in joules (see class doc).
    return { cp, wPrime: wPrime * 1000 };
  }

  /**
   * Latest value of a metric on or before `asOfDate`, or null when none was
   * entered by then (or nonsensical, <= 0 — so we never feed wbalStream an
   * invalid CP/W'). `AthleteMetric.date` is a @db.Date (midnight UTC), so
   * `lte: asOfDate` includes a metric dated the same day as the event.
   * Backs the manual W'bal override.
   */
  private async latestMetric(
    athleteId: number,
    type: METRIC_TYPE,
    asOfDate: Date,
  ): Promise<number | null> {
    const metric = await this.prisma.athleteMetric.findFirst({
      where: { athleteId, type, date: { lte: asOfDate } },
      orderBy: { date: 'desc' },
      select: { value: true },
    });
    return metric !== null && metric.value > 0 ? metric.value : null;
  }
}
