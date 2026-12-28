import { subject } from '@casl/ability';

import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  Athlete,
  AthleteMetric,
  ConnectorProvider,
  MetricType,
  Prisma,
} from '@openathlete/database';
import {
  CreateMetricDto,
  HeartRateSuggestionDto,
  ImportAppleHealthMetricsDto,
  UpdateMetricDto,
  metricCalculationMap,
} from '@openathlete/shared';

import {
  FtpChangedEvent,
  HeartRateProfileChangedEvent,
  PlannedLoadInputsChangedEvent,
} from 'src/events';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { savingCompletesHeartRateProfile } from '../helpers/heart-rate-profile';
import { hrMaxSuggestion } from '../helpers/hr-max-suggestion';
import { roundMetricValue } from '../helpers/round-activity-values';
import { PLANNED_LOAD_METRICS } from '../helpers/training-load';

// Both summary reads return the same fields as Prisma's AthleteMetric model.
const METRIC_COLUMNS = Prisma.sql`
  m.athlete_metric_id AS "athleteMetricId", m.athlete_id AS "athleteId",
  m.type, m.date, m.value, m.notes, m.source,
  m.created_at AS "createdAt", m.updated_at AS "updatedAt"
`;

@Injectable()
export class MetricService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  /**
   * TRIMP depends on HR max and resting HR: a change recomputes it. The load
   * of planned sessions also reads threshold HR, VMA and threshold pace: a
   * change of those recomputes it alone. POWER_TSS is scored against the FTP
   * valid on each activity's date: setting, changing or removing one
   * recomputes it (#256).
   */
  private afterChange<T extends Pick<AthleteMetric, 'athleteId' | 'type'>>(
    metric: T,
  ): T {
    if (
      metric.type === MetricType.HR_MAX ||
      metric.type === MetricType.HR_REST
    ) {
      this.eventEmitter?.emit(
        HeartRateProfileChangedEvent.SLUG,
        new HeartRateProfileChangedEvent({ athleteId: metric.athleteId }),
      );
    } else if (
      metric.type === MetricType.FTP_CYCLING ||
      metric.type === MetricType.FTP_RUNNING
    ) {
      this.eventEmitter?.emit(
        FtpChangedEvent.SLUG,
        new FtpChangedEvent({ athleteId: metric.athleteId }),
      );
    } else if (PLANNED_LOAD_METRICS.some((type) => type === metric.type)) {
      this.eventEmitter?.emit(
        PlannedLoadInputsChangedEvent.SLUG,
        new PlannedLoadInputsChangedEvent({ athleteId: metric.athleteId }),
      );
    }
    return metric;
  }

  /**
   * A value an athlete gave in a questionnaire, for one day. A device's
   * value of that day wins: it was measured, the answer is an estimate.
   * Returns whether the metric took the value.
   */
  async recordAnswer(
    athleteId: number,
    type: MetricType,
    date: Date,
    value: number,
  ): Promise<boolean> {
    const existing = await this.prisma.athleteMetric.findUnique({
      where: { athleteId_type_date: { athleteId, type, date } },
      select: { source: true },
    });
    if (existing?.source) return false;
    this.afterChange(
      await this.prisma.athleteMetric.upsert({
        where: { athleteId_type_date: { athleteId, type, date } },
        create: { athleteId, type, date, value },
        update: { value },
      }),
    );
    return true;
  }

  /**
   * Daily values the iOS app read from Apple Health, for the caller's own
   * athlete. Saved as a connector's values: the latest source of a day wins,
   * as with Garmin, and the load is recomputed only when they complete the
   * heart-rate profile. Returns how many were saved.
   */
  async importAppleHealth(
    user: AuthUser,
    dto: ImportAppleHealthMetricsDto,
  ): Promise<{ saved: number }> {
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: user.userId },
      select: { athleteId: true },
    });
    if (!athlete) throw new ForbiddenException();
    const { athleteId } = athlete;
    const metrics = dto.metrics
      .map((metric) => ({
        type: metric.type as MetricType,
        date: new Date(`${metric.date}T00:00:00.000Z`),
        value: roundMetricValue(metric.value),
      }))
      .filter((metric) => !Number.isNaN(metric.date.getTime()));
    if (!metrics.length) return { saved: 0 };
    const completed = await savingCompletesHeartRateProfile(
      this.prisma,
      athleteId,
      metrics.map((metric) => metric.type),
      () =>
        this.prisma.$transaction(
          metrics.map(({ type, date, value }) =>
            this.prisma.athleteMetric.upsert({
              where: { athleteId_type_date: { athleteId, type, date } },
              create: {
                athleteId,
                type,
                date,
                value,
                source: ConnectorProvider.APPLE_HEALTH,
              },
              update: { value, source: ConnectorProvider.APPLE_HEALTH },
            }),
          ),
        ),
    );
    if (completed)
      this.eventEmitter?.emit(
        HeartRateProfileChangedEvent.SLUG,
        new HeartRateProfileChangedEvent({ athleteId }),
      );
    return { saved: metrics.length };
  }

  /**
   * Create a new metric for the authenticated user or a specific athlete (if coach)
   */
  async createMetric(
    user: AuthUser,
    dto: CreateMetricDto,
    athleteId?: Athlete['athleteId'],
  ): Promise<AthleteMetric> {
    const ability = await this.abilities.getFor({ user });

    // Determine which athlete's metric to create
    let targetAthleteId: number;

    if (athleteId) {
      // Check if user can manage this athlete's metrics
      const athlete = await this.prisma.athlete.findUnique({
        where: { athleteId: athleteId },
      });

      if (!athlete) {
        throw new NotFoundException('Athlete not found');
      }

      if (
        !ability.can(
          'manage',
          subject('AthleteMetric', {
            athleteId: athleteId,
          } as AthleteMetric),
        )
      ) {
        throw new ForbiddenException(
          'Not allowed to create metrics for this athlete',
        );
      }

      targetAthleteId = athleteId;
    } else {
      // Use current user's athlete ID
      const athlete = await this.prisma.athlete.findFirst({
        where: {
          user: {
            userId: user.userId,
          },
        },
        select: {
          athleteId: true,
        },
      });

      if (!athlete) {
        throw new NotFoundException('Athlete not found');
      }

      targetAthleteId = athlete.athleteId;
    }

    // Convert date to Date object if it's a string
    const date = typeof dto.date === 'string' ? new Date(dto.date) : dto.date;

    // Check if a metric already exists for this type and date
    const existingMetric = await this.prisma.athleteMetric.findUnique({
      where: {
        athleteId_type_date: {
          athleteId: targetAthleteId,
          type: dto.type as MetricType,
          date,
        },
      },
    });

    if (existingMetric) {
      // Update existing metric instead of creating a new one
      return this.afterChange(
        await this.prisma.athleteMetric.update({
          where: {
            athleteMetricId: existingMetric.athleteMetricId,
          },
          // A value typed in replaces the imported one: it is no longer theirs
          data: {
            value: dto.value,
            notes: dto.notes,
            source: null,
          },
        }),
      );
    }

    return this.afterChange(
      await this.prisma.athleteMetric.create({
        data: {
          type: dto.type as MetricType,
          date,
          value: dto.value,
          notes: dto.notes,
          athlete: {
            connect: {
              athleteId: targetAthleteId,
            },
          },
        },
      }),
    );
  }

  /**
   * Update an existing metric
   */
  async updateMetric(
    user: AuthUser,
    metricId: number,
    dto: UpdateMetricDto,
    athleteId?: Athlete['athleteId'],
  ): Promise<AthleteMetric> {
    const ability = await this.abilities.getFor({ user });

    // Get the metric first to check ownership
    const metric = await this.prisma.athleteMetric.findUnique({
      where: {
        athleteMetricId: metricId,
      },
    });

    if (!metric) {
      throw new NotFoundException('Metric not found');
    }

    // If athleteId is provided, verify it matches the metric's athlete
    if (athleteId && metric.athleteId !== athleteId) {
      throw new ForbiddenException('Metric does not belong to this athlete');
    }

    // Check if user can manage this athlete's metrics
    if (
      !ability.can(
        'manage',
        subject('AthleteMetric', {
          athleteId: metric.athleteId,
        } as AthleteMetric),
      )
    ) {
      throw new ForbiddenException('Not allowed to update this metric');
    }

    return this.afterChange(
      await this.prisma.athleteMetric.update({
        where: {
          athleteMetricId: metricId,
        },
        data: {
          // A corrected value is no longer the provider's
          ...(dto.value !== undefined && { value: dto.value, source: null }),
          ...(dto.notes !== undefined && { notes: dto.notes }),
        },
      }),
    );
  }

  /**
   * Delete a metric
   */
  async deleteMetric(
    user: AuthUser,
    metricId: number,
    athleteId?: Athlete['athleteId'],
  ): Promise<void> {
    const ability = await this.abilities.getFor({ user });

    // Get the metric first to check ownership
    const metric = await this.prisma.athleteMetric.findUnique({
      where: {
        athleteMetricId: metricId,
      },
    });

    if (!metric) {
      throw new NotFoundException('Metric not found');
    }

    // If athleteId is provided, verify it matches the metric's athlete
    if (athleteId && metric.athleteId !== athleteId) {
      throw new ForbiddenException('Metric does not belong to this athlete');
    }

    // Check if user can manage this athlete's metrics
    if (
      !ability.can(
        'manage',
        subject('AthleteMetric', {
          athleteId: metric.athleteId,
        } as AthleteMetric),
      )
    ) {
      throw new ForbiddenException('Not allowed to delete this metric');
    }

    await this.prisma.athleteMetric.delete({
      where: {
        athleteMetricId: metricId,
      },
    });
    this.afterChange(metric);
  }

  /**
   * Get all metrics for the authenticated user or specific athlete
   * Optionally filter by type
   */
  async getMetrics(
    user: AuthUser,
    type?: MetricType,
    athleteId?: Athlete['athleteId'],
    from?: Date,
  ): Promise<AthleteMetric[]> {
    const targetAthleteId = await this.readMetricAthlete(user, athleteId);

    const metrics = await this.prisma.athleteMetric.findMany({
      where: {
        athleteId: targetAthleteId,
        ...(type && { type }),
        ...(from && { date: { gte: from } }),
      },
      orderBy: [{ type: 'asc' }, { date: 'desc' }],
    });

    return metrics;
  }

  async getLatestMetrics(
    user: AuthUser,
    athleteId?: Athlete['athleteId'],
  ): Promise<Record<MetricType, AthleteMetric>> {
    const targetAthleteId = await this.readMetricAthlete(user, athleteId);

    // The unique (athlete_id, type, date) index provides one backward index
    // scan per metric type, including types with no measurements yet.
    const metrics = await this.prisma.$queryRaw<AthleteMetric[]>`
      SELECT ${METRIC_COLUMNS}
      FROM unnest(enum_range(NULL::metric_type)) AS t(type)
      CROSS JOIN LATERAL (
        SELECT * FROM athlete_metric
        WHERE athlete_id = ${targetAthleteId} AND type = t.type
        ORDER BY date DESC
        LIMIT 1
      ) AS m
      ORDER BY m.date DESC
    `;
    return Object.fromEntries(
      metrics.map((metric) => [metric.type, metric]),
    ) as Record<MetricType, AthleteMetric>;
  }

  /** The most recently modified entry of each type, even for historical dates. */
  async getRecentlyUpdatedMetrics(
    user: AuthUser,
    athleteId?: Athlete['athleteId'],
  ): Promise<AthleteMetric[]> {
    const targetAthleteId = await this.readMetricAthlete(user, athleteId);
    return this.prisma.$queryRaw<AthleteMetric[]>`
      SELECT ${METRIC_COLUMNS}
      FROM (
        SELECT DISTINCT ON (type) athlete_metric_id
        FROM athlete_metric
        WHERE athlete_id = ${targetAthleteId}
        ORDER BY type, updated_at DESC, date DESC
      ) AS selected
      JOIN athlete_metric AS m USING (athlete_metric_id)
      ORDER BY m.updated_at DESC, m.type, m.date DESC
    `;
  }

  private async readMetricAthlete(
    user: AuthUser,
    athleteId?: Athlete['athleteId'],
  ): Promise<number> {
    const ability = await this.abilities.getFor({ user });

    let targetAthleteId: number;

    if (athleteId) {
      const athlete = await this.prisma.athlete.findUnique({
        where: { athleteId: athleteId },
      });

      if (!athlete) {
        throw new NotFoundException('Athlete not found');
      }

      if (!ability.can('read', subject('Athlete', athlete))) {
        throw new ForbiddenException('Not allowed to access this athlete');
      }

      targetAthleteId = athleteId;
    } else {
      const athlete = await this.prisma.athlete.findFirst({
        where: {
          user: {
            userId: user.userId,
          },
        },
        select: {
          athleteId: true,
        },
      });

      if (!athlete) {
        throw new NotFoundException('Athlete not found');
      }

      targetAthleteId = athlete.athleteId;
    }

    return targetAthleteId;
  }

  /**
   * The max heart rate the athlete's sessions show, for an athlete without
   * one: proposed, and saved only once they confirm it (createMetric).
   */
  async heartRateSuggestion(
    user: AuthUser,
    athleteId?: Athlete['athleteId'],
  ): Promise<HeartRateSuggestionDto> {
    const ability = await this.abilities.getFor({ user });
    const athlete = await this.prisma.athlete.findFirst({
      where: athleteId ? { athleteId } : { user: { userId: user.userId } },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to access this athlete');
    }
    const known = await this.prisma.athleteMetric.findFirst({
      where: { athleteId: athlete.athleteId, type: MetricType.HR_MAX },
      select: { athleteMetricId: true },
    });
    if (known) return { hrMax: null, sessions: 0 };
    return hrMaxSuggestion(this.prisma, athlete.athleteId);
  }

  /**
   * Get metric history for a specific type
   */
  async getMetricHistory(
    user: AuthUser,
    type: MetricType,
    athleteId?: Athlete['athleteId'],
  ): Promise<AthleteMetric[]> {
    const ability = await this.abilities.getFor({ user });

    // Determine which athlete's metrics to fetch
    let targetAthleteId: number;

    if (athleteId) {
      // Check if user can access this athlete's data
      const athlete = await this.prisma.athlete.findUnique({
        where: { athleteId: athleteId },
      });

      if (!athlete) {
        throw new NotFoundException('Athlete not found');
      }

      if (!ability.can('read', subject('Athlete', athlete))) {
        throw new ForbiddenException('Not allowed to access this athlete');
      }

      targetAthleteId = athleteId;
    } else {
      // Use current user's athlete ID
      const athlete = await this.prisma.athlete.findFirst({
        where: {
          user: {
            userId: user.userId,
          },
        },
        select: {
          athleteId: true,
        },
      });

      if (!athlete) {
        throw new NotFoundException('Athlete not found');
      }

      targetAthleteId = athlete.athleteId;
    }

    const metrics = await this.prisma.athleteMetric.findMany({
      where: {
        athleteId: targetAthleteId,
        type,
      },
      orderBy: {
        date: 'asc',
      },
    });

    return metrics;
  }

  /**
   * Calculate auto-calculable metrics based on current values
   * Returns the calculated value or null if dependencies are missing
   */
  async calculateMetric(
    user: AuthUser,
    type: MetricType,
    athleteId?: Athlete['athleteId'],
  ): Promise<number | null> {
    const config = metricCalculationMap[type as MetricType];
    if (
      !config ||
      !config.canAutoCalculate ||
      !config.dependencies ||
      !config.calculate
    ) {
      return null;
    }

    // Get latest values for dependencies
    const latestMetrics = await this.getLatestMetrics(user, athleteId);
    const values: Partial<Record<MetricType, number>> = {};

    // Check if all dependencies are available
    for (const dep of config.dependencies) {
      const metric = latestMetrics[dep];
      if (!metric) {
        return null; // Missing dependency
      }
      values[dep] = metric.value;
    }

    // Calculate and return the value
    return config.calculate(values);
  }
}
