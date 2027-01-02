import { DelayedError, Job, UnrecoverableError } from 'bullmq';

import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { PrismaService } from '../../prisma/services/prisma.service';
import { GarminPersonalError } from './garmin-personal-client';
import {
  GarminPersonalMetricsService,
  MAX_METRICS_RATE_LIMIT_RETRIES,
  PERSONAL_METRICS_JOB,
  PersonalMetricsJob,
  personalMetricsRange,
} from './garmin-personal-metrics-service';
import {
  GarminPersonalService,
  MAX_ACTIVITY_QUEUE_AGE_MS,
  MAX_ACTIVITY_RATE_LIMIT_RETRIES,
  PERSONAL_ACTIVITY_RETRY_DELAY_MS,
  PERSONAL_QUEUE,
  PersonalActivityLeaseBusy,
  PersonalActivityRetryExpired,
  PersonalJob,
} from './garmin-personal-service';

@Processor(PERSONAL_QUEUE, { concurrency: 2 })
export class GarminPersonalProcessor extends WorkerHost {
  constructor(
    private readonly personal: GarminPersonalService,
    private readonly metrics: GarminPersonalMetricsService,
  ) {
    super();
  }
  async process(job: Job<PersonalJob | PersonalMetricsJob>, token?: string) {
    const retryDeadline = job.timestamp + MAX_ACTIVITY_QUEUE_AGE_MS;
    try {
      if (job.name === PERSONAL_METRICS_JOB)
        return await this.metrics.run(
          job.data as PersonalMetricsJob,
          job.attemptsMade + 1 >= (job.opts.attempts ?? 1),
        );
      return await this.personal.run(job.data as PersonalJob, {
        finalAttempt: job.attemptsMade + 1 >= (job.opts.attempts ?? 1),
        retryDelayMs: PERSONAL_ACTIVITY_RETRY_DELAY_MS * 2 ** job.attemptsMade,
        retryDeadline,
      });
    } catch (error) {
      if (error instanceof PersonalActivityRetryExpired)
        throw new UnrecoverableError(error.code);
      if (error instanceof PersonalActivityLeaseBusy) {
        const retryAt = Math.max(error.retryAt, Date.now() + 1000);
        if (retryAt >= retryDeadline) {
          await this.personal.expireActivityRetry(
            job.data as PersonalJob,
            'unavailable',
          );
          throw new UnrecoverableError('unavailable');
        }
        await job.moveToDelayed(retryAt, token);
        throw new DelayedError();
      }
      if (
        job.name === PERSONAL_METRICS_JOB &&
        error instanceof GarminPersonalError &&
        error.code === 'rate_limited'
      ) {
        const data = job.data as PersonalMetricsJob;
        const retries = data.rateLimitRetries ?? 0;
        if (retries >= MAX_METRICS_RATE_LIMIT_RETRIES)
          throw new UnrecoverableError('rate_limited');
        await job.updateData({ ...data, rateLimitRetries: retries + 1 });
        await job.moveToDelayed(
          Date.now() + (error.retryAfterMs ?? 60000),
          token,
        );
        throw new DelayedError();
      }
      if (
        job.name !== PERSONAL_METRICS_JOB &&
        error instanceof GarminPersonalError &&
        error.code === 'rate_limited'
      ) {
        const data = job.data as PersonalJob;
        const retries = data.rateLimitRetries ?? 0;
        if (retries >= MAX_ACTIVITY_RATE_LIMIT_RETRIES)
          throw new UnrecoverableError('rate_limited');
        const retryAt =
          Date.now() + (error.retryAfterMs ?? PERSONAL_ACTIVITY_RETRY_DELAY_MS);
        if (retryAt >= retryDeadline) {
          await this.personal.expireActivityRetry(data, 'rate_limited');
          throw new UnrecoverableError('rate_limited');
        }
        await job.updateData({ ...data, rateLimitRetries: retries + 1 });
        await job.moveToDelayed(retryAt, token);
        throw new DelayedError();
      }
      if (
        error instanceof GarminPersonalError &&
        ['key_required', 'cancelled'].includes(error.code)
      )
        throw new UnrecoverableError(error.code);
      throw error;
    }
  }
}

@Injectable()
export class GarminPersonalScheduler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly personal: GarminPersonalService,
    private readonly metrics: GarminPersonalMetricsService,
  ) {}
  @Cron('*/5 * * * *', { waitForCompletion: true })
  async recoverWellness() {
    await this.metrics.recoverPending();
  }

  @Cron('17 * * * *', { timeZone: 'UTC' })
  async sync() {
    // Activities of the last week only: what this sync creates notifies the
    // coach and runs the AI summary, so a wider window would flood them
    const endDate = new Date().toISOString().slice(0, 10);
    const startDate = new Date(Date.now() - 6 * 86400000)
      .toISOString()
      .slice(0, 10);
    const accounts = await this.prisma.garminPersonalConnection.findMany({
      where: {
        automatic: true,
        OR: [{ activities: true }, { metrics: true }],
        encryptedCredentials: { not: null },
        status: { not: 'key_required' },
      },
      select: {
        activities: true,
        metrics: true,
        athlete: {
          select: { userId: true, user: { select: { timeZone: true } } },
        },
      },
    });
    for (const account of accounts) {
      try {
        if (account.activities)
          await this.personal.enqueue(
            account.athlete.userId,
            { startDate, endDate },
            true,
          );
      } catch {
        /* A disconnected account or temporarily unavailable queue is retried next hour. */
      }
      if (account.metrics) {
        try {
          await this.metrics.enqueue(
            account.athlete.userId,
            personalMetricsRange(account.athlete.user.timeZone, new Date(), 2),
            'hourly',
          );
        } catch {
          /* Health and activity imports retry independently next hour. */
        }
      }
    }
  }

  @Cron('47 3 * * *', { timeZone: 'UTC' })
  async syncWeeklyMetrics() {
    const accounts = await this.prisma.garminPersonalConnection.findMany({
      where: {
        automatic: true,
        metrics: true,
        encryptedCredentials: { not: null },
        status: { not: 'key_required' },
      },
      select: {
        athlete: {
          select: { userId: true, user: { select: { timeZone: true } } },
        },
      },
    });
    for (const account of accounts) {
      try {
        await this.metrics.enqueue(
          account.athlete.userId,
          personalMetricsRange(account.athlete.user.timeZone),
        );
      } catch {
        /* Retry the wider lookback tomorrow; hourly recent-day sync stays independent. */
      }
    }
  }
}
