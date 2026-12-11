import { Injectable, NotFoundException } from '@nestjs/common';

import { MetricType } from '@openathlete/database';
import {
  Feature,
  MetricPoint,
  MetricProfile,
  MonitoredMetricType,
  MonitoringSeriesDto,
  MonitoringViewDto,
  MonitoringViewQuery,
  READINESS_HISTORY_DAYS,
  computeBaseline,
  customMetricKey,
  metricProfile,
} from '@openathlete/shared';

import {
  addDaysToDateKey,
  validTimeZone,
  zonedClock,
} from 'src/common/utils/time-zone';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { CustomMetricService } from 'src/modules/monitoring/services/custom-metric.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { TrainingLoadService } from './training-load.service';

/** What the monitoring view charts, panel by panel */
export const MONITORING_VIEW_METRICS: MonitoredMetricType[] = [
  MetricType.HRV_LAST_NIGHT_AVG,
  MetricType.HR_REST,
  MetricType.SLEEP_DURATION,
  MetricType.SLEEP_SCORE,
  MetricType.HOOPER_INDEX,
  MetricType.WEIGHT,
  MetricType.BODY_FAT,
] as MonitoredMetricType[];

const dayKey = (date: Date) => date.toISOString().slice(0, 10);

/**
 * One athlete's weeks for their coach: load, form, and each followed value
 * with the athlete's usual band day by day, read from the values before.
 */
@Injectable()
export class MonitoringViewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly trainingLoad: TrainingLoadService,
    private readonly customMetrics: CustomMetricService,
    private readonly features: FeatureAccessService,
  ) {}

  async view(
    user: AuthUser,
    athleteId: number,
    { from, to }: MonitoringViewQuery,
    now = new Date(),
  ): Promise<MonitoringViewDto> {
    // Health data: only a coach who follows the athlete reads it
    const link = await this.prisma.coachAthlete.findFirst({
      where: { userId: user.userId, athleteId },
      select: {
        athlete: {
          select: {
            user: {
              select: { firstName: true, lastName: true, timeZone: true },
            },
          },
        },
      },
    });
    if (!link) throw new NotFoundException();
    await this.features.assertAsCoach(
      user.userId,
      Feature.COACH_MONITORING_VIEW,
      { athleteIds: [athleteId] },
    );
    const person = link.athlete.user;
    const today = zonedClock(now, validTimeZone(person.timeZone)).date;
    const end = to < today ? to : today;
    // The band of the first day needs the norm's days before it
    const historyStart = addDaysToDateKey(from, -READINESS_HISTORY_DAYS);
    const historyFrom = new Date(`${historyStart}T00:00:00Z`);

    const [rows, custom, form] = await Promise.all([
      this.prisma.athleteMetric.findMany({
        where: {
          athleteId,
          type: { in: MONITORING_VIEW_METRICS as MetricType[] },
          date: { gte: historyFrom, lte: new Date(`${end}T00:00:00Z`) },
        },
        orderBy: { date: 'asc' },
        select: { type: true, date: true, value: true },
      }),
      this.customMetrics.seriesFor(user.userId, [athleteId], historyFrom),
      end >= from
        ? this.trainingLoad.getDailyForm(
            user,
            new Date(`${from}T00:00:00Z`),
            new Date(`${end}T00:00:00Z`),
            athleteId,
            false,
          )
        : Promise.resolve([]),
    ]);

    const byType = new Map<string, MetricPoint[]>();
    for (const row of rows) {
      const points = byType.get(row.type) ?? [];
      points.push({ day: dayKey(row.date), value: row.value });
      byType.set(row.type, points);
    }
    const seriesOf = (
      key: string,
      profile: MonitoredMetricType | MetricProfile,
      points: MetricPoint[],
      extra: Pick<MonitoringSeriesDto, 'label' | 'unit' | 'decimals'>,
    ): MonitoringSeriesDto => {
      const band: MonitoringSeriesDto['band'] = [];
      for (let day = from; day <= end; day = addDaysToDateKey(day, 1)) {
        const result = computeBaseline(profile, points, day);
        if (result.status === 'ready') {
          band.push({ day, low: result.low, high: result.high });
        }
      }
      return {
        key,
        ...extra,
        direction:
          (typeof profile === 'string' ? metricProfile(profile) : profile)
            ?.direction ?? 'neutral',
        points: points.filter((point) => point.day >= from && point.day <= end),
        band,
      };
    };

    return {
      athleteId,
      firstName: person.firstName,
      lastName: person.lastName,
      today,
      from,
      to,
      load: form
        .filter((day) => !day.projected && day.date >= from && day.date <= end)
        .map(({ date, load, ctl, atl, tsb }) => ({
          day: date,
          load,
          ctl,
          atl,
          tsb,
        })),
      series: [
        ...MONITORING_VIEW_METRICS.flatMap((type) => {
          const points = byType.get(type);
          return points
            ? [
                seriesOf(type, type, points, {
                  label: null,
                  unit: null,
                  decimals: null,
                }),
              ]
            : [];
        }),
        ...(custom.get(athleteId) ?? []).map((measure) =>
          seriesOf(
            customMetricKey(measure.customMetricId),
            measure.profile,
            measure.series,
            {
              label: measure.name,
              unit: measure.unit,
              decimals: measure.decimals,
            },
          ),
        ),
      ],
    };
  }
}
