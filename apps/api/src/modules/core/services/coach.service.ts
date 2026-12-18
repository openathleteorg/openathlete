import { Injectable, Logger } from '@nestjs/common';

import {
  EventType,
  MetricType,
  TrainingLoadCalculationType,
} from '@openathlete/database';
import {
  CoachAlertDto,
  CoachDashboardAthleteRowDto,
  CoachDashboardResponseDto,
  CoachPeriodTotalsDto,
  DASHBOARD_METRIC_TYPES,
  coachDashboardResponseSchema,
  isOutsideThreshold,
} from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { MonitoringEpisodeService } from 'src/modules/monitoring/services/monitoring-episode.service';
import { MonitoringService } from 'src/modules/monitoring/services/monitoring.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { TrainingLoadService } from './training-load.service';

/** No activity for this long makes an athlete inactive */
const INACTIVE_AFTER_DAYS = 7;
/** Pain reported this recently, and not resolved, is still worth a look */
const PAIN_WITHIN_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
/** How long an athlete who joined shows as new to their coach */
const NEW_ATHLETE_MS = 2 * DAY_MS;
/** Daily metrics older than this are not shown, nor alerted on */
const METRIC_RECENT_DAYS = 7;

type Totals = {
  plannedSessions: number;
  completedSessions: number;
  plannedTime: number;
  completedTime: number;
  completedDistance: number;
  averageRpe: number | null;
  rpeSum: number;
  rpeCount: number;
};
const EMPTY_TOTALS: Totals = {
  plannedSessions: 0,
  completedSessions: 0,
  plannedTime: 0,
  completedTime: 0,
  completedDistance: 0,
  averageRpe: null,
  rpeSum: 0,
  rpeCount: 0,
};
const pickTotals = (totals: Totals): CoachPeriodTotalsDto => ({
  plannedSessions: totals.plannedSessions,
  completedSessions: totals.completedSessions,
  completedTime: totals.completedTime,
  completedDistance: totals.completedDistance,
});

@Injectable()
export class CoachService {
  private readonly logger = new Logger(CoachService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly trainingLoad: TrainingLoadService,
    private readonly monitoring: MonitoringService,
    private readonly episodes: MonitoringEpisodeService,
  ) {}

  /** Fitness, fatigue and form today; null when the athlete has no load. */
  private async form(user: AuthUser, athleteId: number) {
    try {
      const metrics = await this.trainingLoad.getTrainingLoadMetrics(
        user,
        TrainingLoadCalculationType.TRIMP,
        undefined,
        athleteId,
      );
      if (metrics.ctl === 0 && metrics.atl === 0) return null;
      return {
        ctl: metrics.ctl,
        atl: metrics.atl,
        tsb: metrics.tsb,
      };
    } catch (error) {
      // One athlete's load must not take the whole dashboard down
      this.logger.warn(
        `Form of athlete ${athleteId} unavailable: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  private defaultPeriod(): { start: Date; end: Date } {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 28); // last 4 weeks
    start.setHours(0, 0, 0, 0);
    end.setHours(23, 59, 59, 999);
    return { start, end };
  }

  /** Sessions planned and done, volume and mean RPE, athlete by athlete */
  private async periodTotals(athleteIds: number[], start: Date, end: Date) {
    const [planned, activities] = await Promise.all([
      this.prisma.event.findMany({
        where: {
          athleteId: { in: athleteIds },
          type: EventType.TRAINING,
          startDate: { gte: start, lte: end },
        },
        select: {
          athleteId: true,
          training: { select: { goalDuration: true } },
        },
      }),
      this.prisma.event.findMany({
        where: {
          athleteId: { in: athleteIds },
          type: EventType.ACTIVITY,
          startDate: { gte: start, lte: end },
        },
        select: {
          athleteId: true,
          startDate: true,
          endDate: true,
          activity: { select: { distance: true, rpe: true } },
        },
      }),
    ]);
    const totals = new Map<number, Totals>();
    const of = (athleteId: number) => {
      let entry = totals.get(athleteId);
      if (!entry) {
        entry = { ...EMPTY_TOTALS, rpeSum: 0, rpeCount: 0 };
        totals.set(athleteId, entry);
      }
      return entry;
    };
    for (const event of planned) {
      const entry = of(event.athleteId as number);
      entry.plannedSessions += 1;
      entry.plannedTime += event.training?.goalDuration ?? 0;
    }
    for (const event of activities) {
      const entry = of(event.athleteId as number);
      entry.completedSessions += 1;
      entry.completedTime += Math.max(
        0,
        Math.floor(
          (event.endDate.getTime() - event.startDate.getTime()) / 1000,
        ),
      );
      entry.completedDistance += event.activity?.distance ?? 0;
      if (event.activity?.rpe != null) {
        entry.rpeSum += event.activity.rpe;
        entry.rpeCount += 1;
      }
    }
    for (const entry of totals.values()) {
      entry.averageRpe = entry.rpeCount
        ? Math.round((entry.rpeSum / entry.rpeCount) * 10) / 10
        : null;
    }
    return totals;
  }

  /**
   * The latest value of each metric type per athlete, over the last days:
   * an old weight or a month-old sleep says nothing about this morning.
   */
  private async latestMetrics(
    athleteIds: number[],
    types: MetricType[],
    now: Date,
  ) {
    const rows = await this.prisma.athleteMetric.findMany({
      where: {
        athleteId: { in: athleteIds },
        type: { in: types },
        date: { gte: new Date(now.getTime() - METRIC_RECENT_DAYS * DAY_MS) },
      },
      orderBy: [{ athleteId: 'asc' }, { type: 'asc' }, { date: 'desc' }],
      distinct: ['athleteId', 'type'],
      select: { athleteId: true, type: true, value: true, date: true },
    });
    const byAthlete = new Map<
      number,
      Record<string, { value: number; date: string }>
    >();
    for (const row of rows) {
      const entry = byAthlete.get(row.athleteId) ?? {};
      entry[row.type] = {
        value: row.value,
        date: row.date.toISOString().slice(0, 10),
      };
      byAthlete.set(row.athleteId, entry);
    }
    return byAthlete;
  }

  async getCoachDashboard(
    user: AuthUser,
    period?: { start?: Date; end?: Date },
    options: { comparePrevious?: boolean; readiness?: boolean } = {},
  ): Promise<CoachDashboardResponseDto> {
    // Resolve period
    const { start, end } = (() => {
      if (period?.start && period?.end)
        return { start: period.start, end: period.end };
      return this.defaultPeriod();
    })();

    // Get coached athletes for this user
    const coachedAthletes = await this.prisma.athlete.findMany({
      where: { coachAthletes: { some: { userId: user.userId } } },
      include: {
        user: {
          select: {
            userId: true,
            firstName: true,
            lastName: true,
            email: true,
            demoOwnerId: true,
            timeZone: true,
          },
        },
        providerAccounts: {
          where: { status: 'active' },
          select: { providerAccountId: true },
          take: 1,
        },
        coachAthletes: {
          where: { userId: user.userId },
          select: { connectRemindedAt: true, createdAt: true },
        },
      },
    });

    const athleteIds = coachedAthletes.map((a) => a.athleteId);
    if (athleteIds.length === 0) {
      return coachDashboardResponseSchema.parse({
        period: { start: start.toISOString(), end: end.toISOString() },
        athletes: [],
      });
    }

    const totals = await this.periodTotals(athleteIds, start, end);
    // The period of the same length just before, to compare with
    const previousTotals = options.comparePrevious
      ? await this.periodTotals(
          athleteIds,
          new Date(start.getTime() - (end.getTime() - start.getTime()) - 1),
          new Date(start.getTime() - 1),
        )
      : null;

    const now = new Date();
    const athleteUserIds = coachedAthletes.map((a) => a.userId);
    const [lastActivities, injuries, unread, forms] = await Promise.all([
      // The latest activity ever: an inactive athlete has none in the period
      this.prisma.event.groupBy({
        by: ['athleteId'],
        where: {
          athleteId: { in: athleteIds },
          type: EventType.ACTIVITY,
          startDate: { lte: now },
        },
        _max: { endDate: true },
      }),
      this.prisma.athleteInjury.findMany({
        where: {
          athleteId: { in: athleteIds },
          status: { not: 'RESOLVED' },
          updatedAt: {
            gte: new Date(now.getTime() - PAIN_WITHIN_DAYS * DAY_MS),
          },
        },
        orderBy: { painScore: 'desc' },
        select: {
          athleteId: true,
          location: true,
          painScore: true,
          updatedAt: true,
        },
      }),
      // Messages from each athlete, in conversations the coach is part of
      this.prisma.message.groupBy({
        by: ['senderId'],
        where: {
          senderId: { in: athleteUserIds },
          thread: { participants: { some: { userId: user.userId } } },
          readReceipts: { none: { userId: user.userId } },
        },
        _count: { _all: true },
      }),
      Promise.all(athleteIds.map((id) => this.form(user, id))),
    ]);
    // Today's state: every athlete's followed metrics in one query. Without
    // the tool, the demo athlete alone shows it: where a coach tries it
    const assessed = coachedAthletes.filter(
      (a) => options.readiness || a.user.demoOwnerId === user.userId,
    );
    const [series, episodes, coach] = assessed.length
      ? await Promise.all([
          this.monitoring.loadSeries(
            assessed.map((a) => ({
              athleteId: a.athleteId,
              timeZone: a.user.timeZone,
            })),
            now,
            user.userId,
          ),
          this.episodes.openEpisodes(
            user.userId,
            assessed.map((a) => a.athleteId),
          ),
          this.prisma.user.findUnique({
            where: { userId: user.userId },
            select: { coachDashboard: true },
          }),
        ])
      : [null, null, null];
    // Custom measures are no health data the readiness tool withholds
    const customValues = await this.monitoring.latestCustomValues(
      user.userId,
      athleteIds,
    );
    const thresholds = await this.prisma.coachMetricThreshold.findMany({
      where: { coachUserId: user.userId, athleteId: { in: athleteIds } },
      select: { athleteId: true, metricType: true, min: true, max: true },
    });
    const metrics = await this.latestMetrics(
      athleteIds,
      [
        ...new Set<MetricType>([
          ...(DASHBOARD_METRIC_TYPES as readonly MetricType[]),
          ...thresholds.map((threshold) => threshold.metricType),
        ]),
      ],
      now,
    );

    // The coach's own questionnaires: due over the period, and answered
    const ofCoach = {
      athleteId: { in: athleteIds },
      questionnaire: { questionnaire: { coachUserId: user.userId } },
    };
    const [dueQuestionnaires, lastAnswers] = await Promise.all([
      this.prisma.event.findMany({
        where: {
          ...ofCoach,
          startDate: { gte: start, lt: end < now ? end : now },
        },
        select: {
          athleteId: true,
          questionnaire: { select: { answeredAt: true } },
        },
      }),
      // The day of the latest questionnaire answered, per athlete
      this.prisma.event.groupBy({
        by: ['athleteId'],
        where: {
          athleteId: { in: athleteIds },
          questionnaire: {
            questionnaire: { coachUserId: user.userId },
            answeredAt: { not: null },
          },
        },
        _max: { startDate: true },
      }),
    ]);

    // Build rows
    const rows: CoachDashboardAthleteRowDto[] = coachedAthletes.map(
      (a, index) => {
        const lastActivity =
          lastActivities.find((l) => l.athleteId === a.athleteId)?._max
            .endDate ?? null;
        const form = forms[index];
        const alerts: CoachAlertDto[] = [];
        const pain = injuries.find((i) => i.athleteId === a.athleteId);
        if (pain) {
          alerts.push({
            type: 'pain',
            location: pain.location,
            painScore: pain.painScore,
          });
        }
        const idleDays = lastActivity
          ? Math.floor((now.getTime() - lastActivity.getTime()) / DAY_MS)
          : null;
        if (
          idleDays === null &&
          a.providerAccounts.length === 0 &&
          // A demo athlete has no inbox to remind
          a.user.demoOwnerId === null
        ) {
          // Nothing can arrive yet: what the coach can do is remind them
          const reminded = a.coachAthletes
            .map((link) => link.connectRemindedAt?.getTime() ?? 0)
            .reduce((latest, at) => Math.max(latest, at), 0);
          alerts.push({
            type: 'not_connected',
            remindedAt: reminded ? new Date(reminded).toISOString() : null,
          });
        } else if (idleDays === null || idleDays >= INACTIVE_AFTER_DAYS) {
          alerts.push({ type: 'inactive', days: idleDays });
        }
        const own = totals.get(a.athleteId) ?? EMPTY_TOTALS;
        const latest = metrics.get(a.athleteId) ?? {};
        for (const threshold of thresholds) {
          if (threshold.athleteId !== a.athleteId) continue;
          const reading = latest[threshold.metricType];
          if (!reading) continue;
          if (isOutsideThreshold(reading.value, threshold)) {
            alerts.push({
              type: 'threshold',
              metricType: threshold.metricType,
              value: reading.value,
              min: threshold.min,
              max: threshold.max,
              date: reading.date,
            });
          }
        }
        const readiness = (() => {
          const athleteSeries = series?.get(a.athleteId);
          if (!athleteSeries) return { locked: true as const };
          const reportedPains = injuries
            .filter((injury) => injury.athleteId === a.athleteId)
            .map((injury) => ({
              location: injury.location,
              painScore: injury.painScore,
              reportedOn: injury.updatedAt.toISOString().slice(0, 10),
            }));
          const assessed = this.monitoring.assess(athleteSeries, {
            tsb: form?.tsb ?? null,
            pains: reportedPains,
          });
          const applied = this.episodes.applyToReadiness(
            assessed,
            episodes?.get(a.athleteId),
            coach?.coachDashboard,
          );
          alerts.push(...applied.alerts);
          return applied.readiness;
        })();
        const compliance =
          own.plannedSessions > 0
            ? Math.round((own.completedSessions / own.plannedSessions) * 100)
            : 0;
        return {
          athleteId: a.athleteId,
          userId: a.user?.userId ?? null,
          firstName: a.user?.firstName ?? null,
          lastName: a.user?.lastName ?? null,
          // A demo athlete's address is a placeholder no one reads
          email: a.user.demoOwnerId ? null : a.user.email,
          demo: a.user.demoOwnerId !== null,
          isNew:
            a.user.demoOwnerId === null &&
            a.coachAthletes.some(
              (link) => Date.now() - link.createdAt.getTime() < NEW_ATHLETE_MS,
            ),
          start: start.toISOString(),
          end: end.toISOString(),
          plannedSessions: own.plannedSessions,
          completedSessions: own.completedSessions,
          plannedTime: own.plannedTime,
          completedTime: own.completedTime,
          completedDistance: own.completedDistance,
          lastActivityAt: lastActivity?.toISOString() ?? null,
          compliancePercent: compliance,
          form,
          alerts,
          readiness,
          customMetrics: customValues.get(a.athleteId) ?? {},
          unreadMessages:
            unread.find((u) => u.senderId === a.userId)?._count._all ?? 0,
          averageRpe: own.averageRpe,
          metrics: latest,
          previous: previousTotals
            ? pickTotals(previousTotals.get(a.athleteId) ?? EMPTY_TOTALS)
            : null,
          questionnaires: (() => {
            const due = dueQuestionnaires.filter(
              (event) => event.athleteId === a.athleteId,
            );
            const last = lastAnswers.find(
              (group) => group.athleteId === a.athleteId,
            )?._max.startDate;
            return {
              due: due.length,
              answered: due.filter((event) => event.questionnaire?.answeredAt)
                .length,
              lastAnsweredAt: last?.toISOString() ?? null,
            };
          })(),
        };
      },
    );

    // Athletes who need attention first: by state, then by alerts
    const rank = (row: CoachDashboardAthleteRowDto) =>
      'locked' in row.readiness
        ? 0
        : { alert: 0, watch: 1, unknown: 2, ok: 3 }[row.readiness.level];
    rows.sort(
      (a, b) =>
        rank(a) - rank(b) ||
        b.alerts.length - a.alerts.length ||
        `${a.firstName} ${a.lastName}`.localeCompare(
          `${b.firstName} ${b.lastName}`,
        ),
    );

    return coachDashboardResponseSchema.parse({
      period: { start: start.toISOString(), end: end.toISOString() },
      athletes: rows,
    });
  }
}
