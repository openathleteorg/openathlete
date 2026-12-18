import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { MetricType } from '@openathlete/database';
import {
  Feature,
  MONITORED_METRIC_TYPES,
  coachDashboardSettingsSchema,
} from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { MonitoringEpisodeService } from './monitoring-episode.service';
import { MonitoringService } from './monitoring.service';

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Evaluates the automatic alerts of each coach and athlete: when a new
 * value arrives, and at most once a day otherwise so episodes close. The
 * API and the worker both run it: a pair is claimed by moving its check
 * forward before anything is sent, as metric thresholds do.
 */
@Injectable()
export class MonitoringScheduler {
  private readonly logger = new Logger(MonitoringScheduler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly monitoring: MonitoringService,
    private readonly episodes: MonitoringEpisodeService,
    private readonly features: FeatureAccessService,
  ) {}

  @Cron('*/15 * * * *')
  async evaluateAutoAlerts(now = new Date()): Promise<number> {
    const links = await this.prisma.coachAthlete.findMany({
      distinct: ['userId', 'athleteId'],
      select: {
        userId: true,
        athleteId: true,
        user: {
          select: { language: true, coachDashboard: true },
        },
        athlete: {
          select: {
            user: {
              select: { firstName: true, lastName: true, timeZone: true },
            },
          },
        },
      },
    });
    if (!links.length) return 0;

    const athleteIds = [...new Set(links.map((link) => link.athleteId))];
    const [updates, checks] = await Promise.all([
      this.prisma.athleteMetric.groupBy({
        by: ['athleteId'],
        where: {
          athleteId: { in: athleteIds },
          type: { in: MONITORED_METRIC_TYPES as MetricType[] },
        },
        _max: { updatedAt: true },
      }),
      this.prisma.coachMonitoringCheck.findMany({
        where: { athleteId: { in: athleteIds } },
      }),
    ]);
    const lastUpdate = new Map(
      updates.map((row) => [row.athleteId, row._max.updatedAt]),
    );
    const checkOf = new Map(
      checks.map((check) => [`${check.coachUserId}:${check.athleteId}`, check]),
    );
    const allowed = new Map<number, boolean>();

    let delivered = 0;
    for (const link of links) {
      const athleteUser = link.athlete.user;
      const today = this.monitoring.todayOf(
        { athleteId: link.athleteId, timeZone: athleteUser.timeZone },
        now,
      );
      const updatedAt = lastUpdate.get(link.athleteId) ?? null;
      const check = checkOf.get(`${link.userId}:${link.athleteId}`);
      if (!check) {
        // A new pair starts from now: no push about the past
        await this.prisma.coachMonitoringCheck
          .create({
            data: {
              coachUserId: link.userId,
              athleteId: link.athleteId,
              checkedAt: updatedAt ?? now,
              evaluatedOn: new Date(`${today}T00:00:00Z`),
            },
          })
          .catch(() => undefined);
        continue;
      }
      const hasNews = updatedAt !== null && updatedAt > check.checkedAt;
      const newDay = dayOf(check.evaluatedOn) < today;
      if (!hasNews && !newDay) continue;

      const claimed = await this.prisma.coachMonitoringCheck.updateMany({
        where: {
          monitoringCheckId: check.monitoringCheckId,
          checkedAt: check.checkedAt,
          evaluatedOn: check.evaluatedOn,
        },
        data: {
          checkedAt: hasNews ? (updatedAt as Date) : check.checkedAt,
          evaluatedOn: new Date(`${today}T00:00:00Z`),
        },
      });
      if (claimed.count === 0) continue;

      // A coach without the tool keeps the alerts they turned on; nobody
      // gets them only by default
      if (!allowed.has(link.userId)) {
        const configured = Boolean(
          coachDashboardSettingsSchema.safeParse(link.user.coachDashboard ?? {})
            .data?.autoAlerts,
        );
        allowed.set(
          link.userId,
          configured ||
            (await this.features.canAsCoach(
              link.userId,
              Feature.COACH_AUTO_ALERTS,
            )),
        );
      }
      if (!allowed.get(link.userId)) continue;

      try {
        const series = await this.monitoring.loadSeries(
          [{ athleteId: link.athleteId, timeZone: athleteUser.timeZone }],
          now,
          link.userId,
        );
        const readiness = this.monitoring.assess(
          series.get(link.athleteId) as NonNullable<
            ReturnType<typeof series.get>
          >,
        );
        delivered += await this.episodes.evaluate(
          {
            userId: link.userId,
            language: link.user.language,
            coachDashboard: link.user.coachDashboard,
          },
          {
            athleteId: link.athleteId,
            name:
              athleteUser.firstName?.trim() ||
              `${athleteUser.lastName ?? ''}`.trim(),
          },
          readiness,
          today,
          now,
        );
      } catch (error) {
        // One athlete must not stop the others
        this.logger.warn(
          `Automatic alerts of athlete ${link.athleteId} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (delivered > 0) this.logger.log(`Sent ${delivered} automatic alerts`);
    return delivered;
  }
}
