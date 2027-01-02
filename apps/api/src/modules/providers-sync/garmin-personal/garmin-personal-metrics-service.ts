import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ConnectorProvider, Prisma } from '@openathlete/database';
import {
  ApiEnvSchemaType,
  GarminPersonalMetricsResult,
  GarminPersonalMetricsStatus,
  GarminPersonalSync,
  garminPersonalMetricsResultSchema,
  garminPersonalMetricsStatusSchema,
  garminPersonalMetricsSyncSchema,
} from '@openathlete/shared';

import { peppersOf } from 'src/common/security/peppers';

import { savingCompletesHeartRateProfile } from '../../core/helpers/heart-rate-profile';
import { roundMetricValue } from '../../core/helpers/round-activity-values';
import { SleepNightService } from '../../core/services/sleep-night.service';
import { PrismaService } from '../../prisma/services/prisma.service';
import { QueueService } from '../../queue/queue.service';
import { GarminPersonalCipher } from './garmin-personal-cipher';
import {
  GarminPersonalClient,
  GarminPersonalError,
} from './garmin-personal-client';
import {
  PersonalHealthMetric,
  mapPersonalHealth,
} from './garmin-personal-health.mapper';
import { buildPersonalNight } from './garmin-personal-night';

export const PERSONAL_METRICS_JOB = 'metrics-day';
export const MAX_METRICS_RATE_LIMIT_RETRIES = 3;
export interface PersonalMetricsJob {
  connectionId: number;
  batchId: string;
  date: string;
  version: number;
  rateLimitRetries?: number;
  dispatch?: number;
}
const DAY_MS = 86400000;
const QUEUED_TTL = 5 * 60000;
const MAX_IN_FLIGHT = 2;
const MAX_DISPATCHES = 3;
const MAX_ATTEMPTS = 3;
const activeDays = ['queued', 'running'];

function jobId(batchId: string, date: string, dispatch: number) {
  const id = `personal-metrics-${batchId}-${date}`;
  return dispatch === 1 ? id : `${id}-${dispatch}`;
}
const LEASE_MS = 3 * 60000;
const credentialsSchema = z.object({
  apiKey: z.string().min(1),
  token: z.string().min(1),
  expiresAt: z.number().finite(),
});
const empty = (): GarminPersonalMetricsResult => ({
  imported: 0,
  updated: 0,
  preserved: 0,
  missing: 0,
  warnings: [],
});
const json = (value: GarminPersonalMetricsResult) =>
  value as Prisma.InputJsonValue;
const dateOf = (date: string) => new Date(`${date}T00:00:00Z`);
const keyOf = (date: Date) => date.toISOString().slice(0, 10);

export function personalMetricsRange(
  timeZone: string | null | undefined,
  now = new Date(),
  days = 7,
): GarminPersonalSync {
  const endDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone || 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return {
    startDate: keyOf(new Date(dateOf(endDate).getTime() - (days - 1) * DAY_MS)),
    endDate,
  };
}

@Injectable()
export class GarminPersonalMetricsService {
  private readonly logger = new Logger(GarminPersonalMetricsService.name);
  private readonly cipher: GarminPersonalCipher;

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: GarminPersonalClient,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    @Optional()
    @InjectQueue('garmin-personal-sync')
    private readonly jobs: Queue | undefined,
    @Inject(forwardRef(() => QueueService))
    private readonly processing: QueueService,
    @Optional()
    @Inject(forwardRef(() => SleepNightService))
    private readonly sleepNights?: SleepNightService,
  ) {
    this.cipher = new GarminPersonalCipher(peppersOf(config));
  }

  private async connection(
    userId: number,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    // Personal keys belong to their owner, not to an athlete supplied by a caller or coach.
    const athlete = await db.athlete.findUnique({
      where: { userId },
      select: { athleteId: true },
    });
    if (!athlete) throw new ForbiddenException();
    return db.garminPersonalConnection.findUnique({
      where: { athleteId: athlete.athleteId },
      include: {
        athlete: { select: { user: { select: { timeZone: true } } } },
      },
    });
  }

  async status(userId: number): Promise<GarminPersonalMetricsStatus> {
    const c = await this.connection(userId);
    if (!c)
      return {
        status: 'idle',
        startDate: null,
        endDate: null,
        days: 0,
        completed: 0,
        failed: 0,
        error: null,
        result: empty(),
        tasks: [],
      };
    // Keep the original range visible while an hourly refresh catches up.
    const latest =
      (await this.prisma.garminPersonalMetricDay.findFirst({
        where: { connectionId: c.id, status: { in: activeDays } },
        orderBy: { queuedAt: 'asc' },
      })) ??
      (await this.prisma.garminPersonalMetricDay.findFirst({
        where: { connectionId: c.id },
        orderBy: { queuedAt: 'desc' },
      }));
    if (!latest)
      return {
        status: 'idle',
        startDate: null,
        endDate: null,
        days: 0,
        completed: 0,
        failed: 0,
        error: null,
        result: empty(),
        tasks: [],
      };
    const days = await this.prisma.garminPersonalMetricDay.findMany({
      where: { connectionId: c.id, batchId: latest.batchId },
      orderBy: { date: 'asc' },
    });
    const result = empty();
    for (const row of days) {
      const parsed = garminPersonalMetricsResultSchema.safeParse(row.result);
      if (!parsed.success) continue;
      for (const field of [
        'imported',
        'updated',
        'preserved',
        'missing',
      ] as const)
        result[field] += parsed.data[field];
      result.warnings = [
        ...new Set([...result.warnings, ...parsed.data.warnings]),
      ];
    }
    const running = days.some((row) => row.status === 'running');
    const queued = days.some((row) => row.status === 'queued');
    const failed = days.filter((row) => row.status === 'failed').length;
    const completed = days.filter((row) =>
      ['completed', 'partial'].includes(row.status),
    ).length;
    const status = running
      ? 'running'
      : queued
        ? 'queued'
        : failed === days.length
          ? 'failed'
          : failed > 0 || result.warnings.length > 0
            ? 'partial'
            : 'completed';
    return garminPersonalMetricsStatusSchema.parse({
      batchId: latest.batchId,
      recalculating: await this.processing.isTrainingLoadRecalculationPending(
        c.athleteId,
      ),
      status,
      startDate: keyOf(days[0].date),
      endDate: keyOf(days[days.length - 1].date),
      days: days.length,
      completed,
      failed,
      error: days.find((row) => row.error)?.error ?? null,
      result,
      tasks: days.map((row) => ({
        date: keyOf(row.date),
        status: row.status,
        error: row.error,
      })),
    });
  }

  async enqueue(
    userId: number,
    range: GarminPersonalSync,
    mode: 'manual' | 'hourly' = 'manual',
  ) {
    if (!this.jobs) throw new BadRequestException('PROVIDER_NOT_CONFIGURED');
    range = garminPersonalMetricsSyncSchema.parse(range);
    const owner = await this.connection(userId);
    if (
      range.endDate > personalMetricsRange(owner?.athlete.user.timeZone).endDate
    )
      throw new BadRequestException('invalid_date_range');
    const batchId = randomUUID();
    const connectionId = await this.prisma.$transaction(
      async (tx) => {
        const c = await this.connection(userId, tx);
        if (!c?.encryptedCredentials || c.status === 'key_required')
          throw new BadRequestException('key_required');
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(72468, ${c.athleteId}::integer)`;
        const current = await tx.garminPersonalConnection.findUniqueOrThrow({
          where: { id: c.id },
        });
        if (
          !current.metrics ||
          !current.encryptedCredentials ||
          current.status === 'key_required'
        )
          throw new BadRequestException('imports_disabled');
        const active = await tx.garminPersonalMetricDay.findMany({
          where: { connectionId: c.id, status: { in: activeDays } },
          select: { batchId: true },
          distinct: ['batchId'],
        });
        if (mode === 'hourly' && !current.automatic) return null;
        if (active.length && mode === 'manual') return null;
        const covered = new Set<number>();
        if (active.length) {
          // Include days already completed in an active batch. Replacing one
          // would shrink its reported range and repeat its Garmin requests.
          const days = await tx.garminPersonalMetricDay.findMany({
            where: {
              connectionId: c.id,
              batchId: { in: active.map((day) => day.batchId) },
              date: {
                gte: dateOf(range.startDate),
                lte: dateOf(range.endDate),
              },
            },
            select: { date: true },
          });
          for (const day of days) covered.add(day.date.getTime());
        }
        const queuedAt = new Date();
        let added = false;
        for (
          let time = dateOf(range.endDate).getTime();
          time >= dateOf(range.startDate).getTime();
          time -= DAY_MS
        ) {
          if (covered.has(time)) continue;
          const date = new Date(time);
          await tx.garminPersonalMetricDay.upsert({
            where: { connectionId_date: { connectionId: c.id, date } },
            create: {
              connectionId: c.id,
              date,
              batchId,
              version: current.version,
              queuedAt,
              dispatches: 0,
              failures: 0,
              cooldowns: 0,
            },
            update: {
              batchId,
              version: current.version,
              queuedAt,
              dispatches: 0,
              failures: 0,
              cooldowns: 0,
              status: 'queued',
              error: null,
              result: Prisma.DbNull,
              leaseId: null,
              leaseUntil: null,
            },
          });
          added = true;
        }
        return added ? c.id : null;
      },
      { timeout: 15000 },
    );
    if (connectionId === null) return { queued: false };
    // Acknowledgement means the range is durable. If Redis is unavailable,
    // the recovery sweep can still deliver it without a second submission.
    await this.advance(connectionId);
    return { queued: true };
  }

  // Keep existing slots, including cooldowns, before filling them newest first.
  private slots(
    connectionId: number,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    return db.garminPersonalMetricDay.findMany({
      where: { connectionId, status: { in: activeDays } },
      orderBy: [{ dispatches: 'desc' }, { date: 'desc' }],
      take: MAX_IN_FLIGHT,
    });
  }

  private async dispatch(connectionId: number) {
    if (!this.jobs) return;
    // An hourly refresh can insert a newer day while another worker is
    // filling a slot. Serialize reservations, keeping Redis outside the lock.
    const jobs = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(72469, ${connectionId}::integer)`;
      const days = await this.slots(connectionId, tx);
      const deliveries = [];
      for (const day of days) {
        if (day.dispatches || day.status !== 'queued') continue;
        const reserved = await tx.garminPersonalMetricDay.updateMany({
          where: {
            id: day.id,
            batchId: day.batchId,
            status: 'queued',
            dispatches: 0,
          },
          data: { dispatches: 1 },
        });
        if (!reserved.count) continue;
        deliveries.push(
          this.delivery(
            {
              connectionId,
              batchId: day.batchId,
              date: keyOf(day.date),
              version: day.version,
            },
            0,
          ),
        );
      }
      return deliveries;
    });
    if (jobs.length) await this.jobs.addBulk(jobs);
  }

  private delivery(data: PersonalMetricsJob, failures: number) {
    return {
      name: PERSONAL_METRICS_JOB,
      data,
      opts: {
        jobId: jobId(data.batchId, data.date, data.dispatch ?? 1),
        attempts: MAX_ATTEMPTS - failures,
        backoff: { type: 'exponential' as const, delay: 60000 },
        removeOnComplete: { age: 86400, count: 1000 },
        removeOnFail: { age: 604800, count: 1000 },
      },
    };
  }

  // Recover even when the athlete has disabled automatic imports and has
  // closed Settings. A failed Redis lookup is not proof that a job was lost.
  async recoverPending() {
    if (!this.jobs || !this.config.get('GARMIN_PERSONAL_API_ENABLED')) return;
    const connections = await this.prisma.garminPersonalMetricDay.findMany({
      where: { status: { in: activeDays } },
      select: { connectionId: true },
      distinct: ['connectionId'],
    });
    for (const { connectionId } of connections) {
      try {
        await this.recover(connectionId);
      } catch {
        this.logger.warn(
          'Garmin Personal wellness recovery will retry on the next sweep',
        );
      }
    }
  }

  private async recover(connectionId: number) {
    if (!this.jobs) return;
    const days = await this.slots(connectionId);
    for (const day of days) {
      if (!day.dispatches) continue;
      const expires =
        day.status === 'running'
          ? (day.leaseUntil?.getTime() ?? 0)
          : (day.leaseUntil ?? day.updatedAt).getTime() + QUEUED_TTL;
      if (expires > Date.now()) continue;
      const date = keyOf(day.date);
      const job = await this.jobs.getJob(
        jobId(day.batchId, date, day.dispatches),
      );
      const state = await job?.getState();
      if (
        state &&
        ['waiting', 'delayed', 'active', 'prioritized'].includes(state)
      )
        continue;
      const exhausted = day.dispatches >= MAX_DISPATCHES;
      const changed = await this.prisma.garminPersonalMetricDay.updateMany({
        where: {
          id: day.id,
          batchId: day.batchId,
          status: day.status,
          updatedAt: day.updatedAt,
          dispatches: day.dispatches,
        },
        data: {
          status: exhausted ? 'failed' : 'queued',
          error: exhausted ? 'unavailable' : day.error,
          leaseId: null,
          leaseUntil: null,
          ...(exhausted ? {} : { dispatches: { increment: 1 } }),
        },
      });
      if (!changed.count || exhausted) continue;
      const next = this.delivery(
        {
          connectionId,
          date,
          batchId: day.batchId,
          version: day.version,
          dispatch: day.dispatches + 1,
          rateLimitRetries: day.cooldowns,
        },
        day.failures,
      );
      await this.jobs.add(next.name, next.data, next.opts);
    }
    await this.dispatch(connectionId);
  }

  async run(job: PersonalMetricsJob, finalAttempt = false) {
    if (this.config.get('GARMIN_PERSONAL_API_ENABLED') !== true) return;
    const c = await this.prisma.garminPersonalConnection.findUnique({
      where: { id: job.connectionId },
    });
    const where = {
      connectionId: job.connectionId,
      date: dateOf(job.date),
      batchId: job.batchId,
      version: job.version,
      dispatches: job.dispatch ?? 1,
    };
    if (!c?.encryptedCredentials || !c.metrics || c.status === 'key_required') {
      await this.prisma.garminPersonalMetricDay.updateMany({
        where: { ...where, status: { in: activeDays } },
        data: {
          status: 'failed',
          error: 'cancelled',
          leaseId: null,
          leaseUntil: null,
        },
      });
      return;
    }
    const leaseId = randomUUID();
    const claimed = await this.prisma.garminPersonalMetricDay.updateMany({
      where: {
        ...where,
        status: 'queued',
        OR: [{ leaseId: null }, { leaseUntil: { lt: new Date() } }],
      },
      data: {
        status: 'running',
        error: null,
        leaseId,
        leaseUntil: new Date(Date.now() + LEASE_MS),
      },
    });
    if (!claimed.count) return;
    const leased = { ...where, leaseId };
    try {
      let credentials: z.infer<typeof credentialsSchema>;
      try {
        credentials = credentialsSchema.parse(
          JSON.parse(this.cipher.decrypt(c.athleteId, c.encryptedCredentials)),
        );
      } catch {
        throw new GarminPersonalError('key_required');
      }
      const renew = async () => {
        credentials = await this.client.authorize(credentials.apiKey);
        await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(72468, ${c.athleteId}::integer)`;
          const live = await tx.garminPersonalMetricDay.count({
            where: { ...leased, status: 'running' },
          });
          if (!live) throw new GarminPersonalError('cancelled');
          const saved = await tx.garminPersonalConnection.updateMany({
            where: {
              id: c.id,
              metrics: true,
              encryptedCredentials: { not: null },
            },
            data: {
              encryptedCredentials: this.cipher.encrypt(
                c.athleteId,
                JSON.stringify(credentials),
              ),
            },
          });
          if (!saved.count) throw new GarminPersonalError('cancelled');
        });
      };
      if (credentials.expiresAt <= Date.now() + 3600000) await renew();
      const result = empty();
      const metrics: PersonalHealthMetric[] = [];
      // Raw payloads the sleep-night builder reads — the daily mapping only
      // keeps the totals and drops the series.
      const nightParts: Partial<
        Record<'sleep' | 'heartRate' | 'hrv', unknown>
      > = {};
      for (const dataset of [
        'sleep',
        'heartRate',
        'hrv',
        'bodyBattery',
        'daily',
        'maxmet',
        'weight',
        'fitnessAge',
      ] as const) {
        const alive = await this.prisma.garminPersonalConnection.count({
          where: {
            id: c.id,
            metrics: true,
            encryptedCredentials: { not: null },
          },
        });
        if (!alive) throw new GarminPersonalError('cancelled');
        const heartbeat = await this.prisma.garminPersonalMetricDay.updateMany({
          where: { ...leased, status: 'running' },
          data: { leaseUntil: new Date(Date.now() + LEASE_MS) },
        });
        if (!heartbeat.count) return;
        const path =
          dataset === 'sleep'
            ? '/sleep-service/sleep/dailySleep'
            : dataset === 'heartRate'
              ? '/wellness-service/wellness/dailyHeartRate'
              : dataset === 'hrv'
                ? `/hrv-service/hrv/${job.date}`
                : dataset === 'bodyBattery'
                  ? '/wellness-service/wellness/bodyBattery/reports/daily'
                  : dataset === 'maxmet'
                    ? `/metrics-service/metrics/maxmet/daily/${job.date}/${job.date}`
                    : dataset === 'weight'
                      ? `/weight-service/weight/all/${job.date}/${job.date}`
                      : dataset === 'fitnessAge'
                        ? `/fitnessage-service/fitnessage/v2/${job.date}`
                        : '/usersummary-service/v2/dailysummaries';
        const get = () =>
          this.client.get(
            credentials,
            path,
            dataset === 'hrv' ||
              dataset === 'maxmet' ||
              dataset === 'weight' ||
              dataset === 'fitnessAge'
              ? undefined
              : dataset === 'bodyBattery' || dataset === 'daily'
                ? { startDate: job.date, endDate: job.date }
                : { date: job.date },
          );
        try {
          let payload: unknown;
          try {
            payload = await get();
          } catch (error) {
            if (
              !(error instanceof GarminPersonalError) ||
              error.code !== 'key_required'
            )
              throw error;
            await renew();
            payload = await get();
          }
          if (
            dataset === 'sleep' ||
            dataset === 'heartRate' ||
            dataset === 'hrv'
          )
            nightParts[dataset] = payload;
          const mapped = mapPersonalHealth(dataset, payload, job.date);
          if (mapped.invalid) {
            result.warnings.push(dataset);
            this.logger.warn(
              `Garmin Personal ${dataset}: unreadable daily response`,
            );
          }
          if (!mapped.metrics.length) result.missing++;
          // Dedicated endpoints win over daily-summary fallbacks for the same type.
          for (const metric of mapped.metrics)
            if (!metrics.some((existing) => existing.type === metric.type))
              metrics.push(metric);
        } catch (error) {
          if (
            !(error instanceof GarminPersonalError) ||
            !['access_denied', 'not_found', 'invalid_response'].includes(
              error.code,
            )
          )
            throw error;
          result.warnings.push(dataset);
          result.missing++;
          this.logger.warn(`Garmin Personal ${dataset}: ${error.code}`);
        }
      }
      const completed = await this.store(
        job,
        leaseId,
        c.athleteId,
        metrics,
        result,
      );
      // The night of `job.date`: window and summary from the sleep payload,
      // heart-rate curve from the two days it spans — Garmin's daily heart
      // rate is per local day and the night crosses midnight — and the HRV
      // curve from the night's readings. A failure here must not fail the
      // day's metrics: the night rebuilds on the next sync.
      if (nightParts.sleep != null && this.sleepNights) {
        try {
          const existing = await this.sleepNights.find(
            c.athleteId,
            job.date,
            ConnectorProvider.GARMIN,
          );
          // Point 1: an official Garmin night carries a stage timeline; the
          // Personal builder has none, so never clobber it on the shared
          // (athlete, date, GARMIN) key.
          // Point 2: a stored Personal night that already has its heart-rate
          // curve is complete — the hourly cron re-queues a two-day window, so
          // re-fetching the previous day every run would burn ~48 GETs/day for
          // data already stored. A night whose previous-day fetch hit a rate
          // limit is never saved, so it is not "complete" and will retry.
          const officialNight = existing?.stages != null;
          const storedHeartRate = existing?.heartRate;
          const build = (previousHeartRate: unknown) =>
            buildPersonalNight({
              day: job.date,
              sleep: nightParts.sleep,
              heartRate: nightParts.heartRate,
              previousHeartRate,
              hrv: nightParts.hrv,
            });
          // Garmin moves the window when the sleep is corrected or read again
          const latest = build(null);
          const nightComplete =
            Array.isArray(storedHeartRate) &&
            storedHeartRate.length > 0 &&
            existing?.startAt.getTime() === latest?.startAt.getTime() &&
            existing?.endAt.getTime() === latest?.endAt.getTime();
          // Point 3: the official connection sends the same nights with their
          // stages, sometimes later: leave them all to it.
          const officialAccount =
            latest && !officialNight && !nightComplete
              ? await this.prisma.providerAccount.findFirst({
                  where: {
                    athleteId: c.athleteId,
                    provider: ConnectorProvider.GARMIN,
                    status: 'active',
                  },
                  select: { providerAccountId: true },
                })
              : null;
          if (latest && !officialNight && !nightComplete && !officialAccount) {
            const previousDay = keyOf(
              new Date(dateOf(job.date).getTime() - DAY_MS),
            );
            let previousHeartRate: unknown = null;
            try {
              previousHeartRate = await this.client.get(
                credentials,
                '/wellness-service/wellness/dailyHeartRate',
                { date: previousDay },
              );
            } catch (error) {
              // Only a genuinely absent or unparseable previous day is
              // swallowable — the night keeps its morning curve. A rate limit
              // (or anything else) must NOT store a half-curve night: rethrow so
              // the night is skipped here and rebuilds on the next sync instead
              // of being saved incomplete and the day marked completed.
              if (
                !(error instanceof GarminPersonalError) ||
                !['not_found', 'invalid_response'].includes(error.code)
              )
                throw error;
            }
            const night = build(previousHeartRate);
            if (night)
              await this.sleepNights.save(
                c.athleteId,
                ConnectorProvider.GARMIN,
                night,
              );
          }
        } catch (error) {
          // The day's metrics stand; the night rebuilds on the next sync,
          // whose two-day window covers it again.
          this.logger.warn(
            `Garmin Personal sleep-night of ${job.date}: ${
              error instanceof Error ? error.message : 'unknown'
            }`,
          );
        }
      }
      // Daily resting-HR changes do not justify recomputing the full history.
      if (completed)
        await this.processing.addTrainingLoadRecalcJob(c.athleteId);
      // Publish completion after derived work has been queued. A client must not
      // observe a completed import and an empty recalculation queue in between.
      const finished = await this.prisma.garminPersonalMetricDay.updateMany({
        where: { ...leased, status: 'running' },
        data: {
          status: result.warnings.length ? 'partial' : 'completed',
          leaseId: null,
          leaseUntil: null,
        },
      });
      if (finished.count) await this.advance(job.connectionId);
      return result;
    } catch (error) {
      const code =
        error instanceof GarminPersonalError ? error.code : 'unavailable';
      const wait =
        error instanceof GarminPersonalError && error.retryAfterMs
          ? error.retryAfterMs
          : 60000;
      const terminal =
        code === 'key_required' ||
        code === 'cancelled' ||
        (code === 'rate_limited'
          ? (job.rateLimitRetries ?? 0) >= MAX_METRICS_RATE_LIMIT_RETRIES
          : finalAttempt);
      await this.prisma.garminPersonalMetricDay.updateMany({
        where: leased,
        data: {
          status: terminal ? 'failed' : 'queued',
          error: code,
          ...(terminal
            ? {}
            : code === 'rate_limited'
              ? { cooldowns: (job.rateLimitRetries ?? 0) + 1 }
              : { failures: { increment: 1 } }),
          leaseId: null,
          leaseUntil: terminal ? null : new Date(Date.now() + wait),
        },
      });
      if (code === 'key_required')
        await this.prisma.garminPersonalConnection.updateMany({
          where: {
            id: c.id,
            version: c.version,
            encryptedCredentials: { not: null },
          },
          data: { status: 'key_required', error: code },
        });
      if (terminal) await this.advance(job.connectionId);
      this.logger.warn(`Garmin Personal wellness task: ${code}`);
      throw error instanceof GarminPersonalError
        ? error
        : new GarminPersonalError('unavailable');
    }
  }

  // A queue outage after a committed day must never retry that day's reads.
  private async advance(connectionId: number) {
    try {
      await this.dispatch(connectionId);
    } catch {
      this.logger.warn(
        'Garmin Personal wellness dispatch will retry on the next sweep',
      );
    }
  }

  private async store(
    job: PersonalMetricsJob,
    leaseId: string,
    athleteId: number,
    metrics: PersonalHealthMetric[],
    result: GarminPersonalMetricsResult,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(72468, ${athleteId}::integer)`;
        const c = await tx.garminPersonalConnection.findUnique({
          where: { id: job.connectionId },
        });
        const task = await tx.garminPersonalMetricDay.findFirst({
          where: {
            connectionId: job.connectionId,
            date: dateOf(job.date),
            batchId: job.batchId,
            version: job.version,
            leaseId,
            status: 'running',
          },
        });
        if (!c?.metrics || !c.encryptedCredentials || !task)
          throw new GarminPersonalError('cancelled');
        const completed = await savingCompletesHeartRateProfile(
          tx,
          athleteId,
          metrics.map((metric) => metric.type),
          async () => {
            for (const metric of metrics) {
              const value = roundMetricValue(metric.value);
              const key = {
                athleteId,
                type: metric.type,
                date: dateOf(job.date),
              };
              const previous = await tx.athleteMetric.findUnique({
                where: { athleteId_type_date: key },
              });
              if (!previous) {
                const created = await tx.athleteMetric.createMany({
                  data: { ...key, value, source: 'GARMIN' },
                  skipDuplicates: true,
                });
                result[created.count ? 'imported' : 'preserved']++;
              } else if (
                previous.source === 'GARMIN' &&
                previous.value !== value
              ) {
                const changed = await tx.athleteMetric.updateMany({
                  where: {
                    athleteMetricId: previous.athleteMetricId,
                    source: 'GARMIN',
                    value: previous.value,
                  },
                  data: { value },
                });
                result[changed.count ? 'updated' : 'preserved']++;
              } else result.preserved++;
            }
          },
        );
        await tx.garminPersonalMetricDay.update({
          where: { id: task.id },
          data: {
            error: null,
            result: json(result),
            leaseUntil: new Date(Date.now() + LEASE_MS),
          },
        });
        return completed;
      },
      { timeout: 15000 },
    );
  }
}
