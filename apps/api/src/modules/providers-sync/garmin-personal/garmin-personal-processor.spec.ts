import { DelayedError, Job, UnrecoverableError } from 'bullmq';

import { garminPersonalMetricsSyncSchema } from '@openathlete/shared';

import { PrismaService } from '../../prisma/services/prisma.service';
import { GarminPersonalError } from './garmin-personal-client';
import {
  GarminPersonalMetricsService,
  MAX_METRICS_RATE_LIMIT_RETRIES,
  PERSONAL_METRICS_JOB,
  personalMetricsRange,
} from './garmin-personal-metrics-service';
import {
  GarminPersonalProcessor,
  GarminPersonalScheduler,
} from './garmin-personal-processor';
import {
  GarminPersonalService,
  MAX_ACTIVITY_QUEUE_AGE_MS,
  MAX_ACTIVITY_RATE_LIMIT_RETRIES,
  PersonalActivityLeaseBusy,
  PersonalActivityRetryExpired,
  PersonalJob,
} from './garmin-personal-service';

jest.mock('@garmin/fitsdk', () => ({}));

describe('Garmin Personal scheduling', () => {
  afterEach(() => jest.useRealTimers());
  it('dispatches a worker job to the same receipt-aware import service', async () => {
    const run = jest.fn().mockResolvedValue({ imported: 1 });
    const processor = new GarminPersonalProcessor(
      {
        run,
      } as unknown as GarminPersonalService,
      {} as GarminPersonalMetricsService,
    );
    const timestamp = Date.now();
    const data: PersonalJob = {
      connectionId: 12,
      version: 3,
      startDate: '2026-01-01',
      endDate: '2026-01-07',
    };
    expect(
      await processor.process({
        data,
        timestamp,
        attemptsMade: 1,
        opts: { attempts: 3 },
      } as Job<PersonalJob>),
    ).toEqual({
      imported: 1,
    });
    expect(run).toHaveBeenCalledWith(data, {
      finalAttempt: false,
      retryDelayMs: 120000,
      retryDeadline: timestamp + MAX_ACTIVITY_QUEUE_AGE_MS,
    });
  });
  it('does not retry a rejected key but preserves transient failures for BullMQ retries', async () => {
    const run = jest
      .fn()
      .mockRejectedValueOnce(new GarminPersonalError('key_required'))
      .mockRejectedValueOnce(new GarminPersonalError('unavailable'));
    const processor = new GarminPersonalProcessor(
      {
        run,
      } as unknown as GarminPersonalService,
      {} as GarminPersonalMetricsService,
    );
    await expect(
      processor.process({
        data: {},
        attemptsMade: 0,
        opts: { attempts: 3 },
      } as Job<PersonalJob>),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    await expect(
      processor.process({
        data: {},
        attemptsMade: 0,
        opts: { attempts: 3 },
      } as Job<PersonalJob>),
    ).rejects.toMatchObject({ code: 'unavailable' });
  });
  it('defers an activity cooldown within the original deadline and separate retry budget', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-02T00:05:00Z'));
    const run = jest
      .fn()
      .mockRejectedValue(new GarminPersonalError('rate_limited', 900000));
    const processor = new GarminPersonalProcessor(
      { run } as unknown as GarminPersonalService,
      {} as GarminPersonalMetricsService,
    );
    const job = {
      name: 'pull',
      timestamp: Date.now() - 5 * 60 * 60000,
      data: { rateLimitRetries: MAX_ACTIVITY_RATE_LIMIT_RETRIES - 1 },
      attemptsMade: 1,
      opts: { attempts: 3 },
      updateData: jest.fn(async (data) => {
        job.data = data;
      }),
      moveToDelayed: jest.fn().mockResolvedValue(undefined),
    };
    await expect(
      processor.process(job as unknown as Job<PersonalJob>, 'lock'),
    ).rejects.toBeInstanceOf(DelayedError);
    expect(job.moveToDelayed).toHaveBeenCalledWith(Date.now() + 900000, 'lock');
    expect(job.data.rateLimitRetries).toBe(MAX_ACTIVITY_RATE_LIMIT_RETRIES);
    await expect(
      processor.process(job as unknown as Job<PersonalJob>, 'lock'),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    expect(job.moveToDelayed).toHaveBeenCalledTimes(1);
  });

  it.each([
    new GarminPersonalError('rate_limited', 90 * 60000),
    new PersonalActivityLeaseBusy(Date.parse('2026-01-02T01:15:00Z')),
  ])(
    'does not schedule a retry beyond the original six-hour deadline (%s)',
    async (error) => {
      jest.useFakeTimers().setSystemTime(new Date('2026-01-02T00:05:00Z'));
      const run = jest.fn().mockRejectedValue(error);
      const expireActivityRetry = jest.fn().mockResolvedValue(undefined);
      const processor = new GarminPersonalProcessor(
        { run, expireActivityRetry } as unknown as GarminPersonalService,
        {} as GarminPersonalMetricsService,
      );
      const job = {
        name: 'pull',
        timestamp: Date.now() - 5 * 60 * 60000,
        data: { rateLimitRetries: 1 },
        attemptsMade: 0,
        opts: { attempts: 3 },
        updateData: jest.fn(),
        moveToDelayed: jest.fn(),
      };
      await expect(
        processor.process(job as unknown as Job<PersonalJob>, 'lock'),
      ).rejects.toBeInstanceOf(UnrecoverableError);
      expect(expireActivityRetry).toHaveBeenCalledWith(
        job.data,
        error instanceof GarminPersonalError ? 'rate_limited' : 'unavailable',
      );
      expect(job.updateData).not.toHaveBeenCalled();
      expect(job.moveToDelayed).not.toHaveBeenCalled();
    },
  );

  it('does not retry an activity that the service marked expired', async () => {
    const run = jest
      .fn()
      .mockRejectedValue(new PersonalActivityRetryExpired('rate_limited'));
    const processor = new GarminPersonalProcessor(
      { run } as unknown as GarminPersonalService,
      {} as GarminPersonalMetricsService,
    );
    await expect(
      processor.process({
        name: 'pull',
        timestamp: Date.now(),
        data: {},
        attemptsMade: 0,
        opts: { attempts: 3 },
      } as Job<PersonalJob>),
    ).rejects.toBeInstanceOf(UnrecoverableError);
  });

  it('delays a redelivered activity job while a database lease is live', async () => {
    const until = Date.now() + 60000;
    const run = jest
      .fn()
      .mockRejectedValue(new PersonalActivityLeaseBusy(until));
    const processor = new GarminPersonalProcessor(
      { run } as unknown as GarminPersonalService,
      {} as GarminPersonalMetricsService,
    );
    const job = {
      name: 'pull',
      timestamp: Date.now(),
      data: {},
      attemptsMade: 0,
      opts: { attempts: 3 },
      moveToDelayed: jest.fn().mockResolvedValue(undefined),
    };
    await expect(
      processor.process(job as unknown as Job<PersonalJob>, 'lock'),
    ).rejects.toBeInstanceOf(DelayedError);
    expect(job.moveToDelayed).toHaveBeenCalledWith(until, 'lock');
  });
  it('pulls seven activity days and two local wellness days only for opted-in accounts and continues after one enqueue failure', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-02T00:05:00Z'));
    const findMany = jest.fn().mockResolvedValue([
      {
        activities: true,
        metrics: true,
        athlete: { userId: 1, user: { timeZone: 'America/Bogota' } },
      },
      {
        activities: true,
        metrics: false,
        athlete: { userId: 2, user: { timeZone: 'UTC' } },
      },
    ]);
    const enqueue = jest
      .fn()
      .mockRejectedValueOnce(new Error('disconnected'))
      .mockResolvedValueOnce({ queued: true });
    const healthEnqueue = jest.fn().mockResolvedValue({ queued: true });
    const scheduler = new GarminPersonalScheduler(
      { garminPersonalConnection: { findMany } } as unknown as PrismaService,
      { enqueue } as unknown as GarminPersonalService,
      { enqueue: healthEnqueue } as unknown as GarminPersonalMetricsService,
    );
    await scheduler.sync();
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          automatic: true,
          OR: [{ activities: true }, { metrics: true }],
          encryptedCredentials: { not: null },
          status: { not: 'key_required' },
        },
      }),
    );
    expect(healthEnqueue).toHaveBeenCalledWith(
      1,
      { startDate: '2025-12-31', endDate: '2026-01-01' },
      'hourly',
    );
    expect(enqueue.mock.calls).toEqual([
      [1, { startDate: '2025-12-27', endDate: '2026-01-02' }, true],
      [2, { startDate: '2025-12-27', endDate: '2026-01-02' }, true],
    ]);
  });
  it('uses the user calendar for wellness across midnight and DST', () => {
    expect(
      personalMetricsRange('America/Bogota', new Date('2026-01-02T00:05:00Z')),
    ).toEqual({ startDate: '2025-12-26', endDate: '2026-01-01' });
    expect(
      personalMetricsRange(
        'America/New_York',
        new Date('2026-03-09T03:30:00Z'),
      ),
    ).toEqual({ startDate: '2026-03-02', endDate: '2026-03-08' });
  });
  it('accepts a local wellness day ahead of UTC without treating it as a future activity', () => {
    const range = personalMetricsRange(
      'Pacific/Kiritimati',
      new Date('2026-01-02T12:00:00Z'),
    );
    expect(range).toEqual({ startDate: '2025-12-28', endDate: '2026-01-03' });
    expect(garminPersonalMetricsSyncSchema.safeParse(range).success).toBe(true);
  });
  it('defers a rate-limited wellness task without spending its transient-error retries', async () => {
    const run = jest
      .fn()
      .mockRejectedValue(new GarminPersonalError('rate_limited', 120000));
    const metrics = { run } as unknown as GarminPersonalMetricsService;
    const processor = new GarminPersonalProcessor(
      {} as GarminPersonalService,
      metrics,
    );
    const moveToDelayed = jest.fn().mockResolvedValue(undefined);
    const job = {
      updateData: jest.fn().mockResolvedValue(undefined),
      name: PERSONAL_METRICS_JOB,
      data: {},
      attemptsMade: 0,
      opts: { attempts: 3 },
      moveToDelayed,
    };
    await expect(
      processor.process(job as unknown as Job<PersonalJob>, 'lock'),
    ).rejects.toBeInstanceOf(DelayedError);
    expect(moveToDelayed).toHaveBeenCalledWith(expect.any(Number), 'lock');
    expect(run).toHaveBeenCalledWith({}, false);
    expect(job.updateData).toHaveBeenCalledWith({ rateLimitRetries: 1 });
  });
  it('revisits seven local days daily without queuing activity imports', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-03-09T03:30:00Z'));
    const findMany = jest
      .fn()
      .mockResolvedValue([
        { athlete: { userId: 1, user: { timeZone: 'America/New_York' } } },
        { athlete: { userId: 2, user: { timeZone: 'Pacific/Kiritimati' } } },
      ]);
    const enqueue = jest
      .fn()
      .mockRejectedValueOnce(new Error('disconnected'))
      .mockResolvedValue({ queued: true });
    const activityEnqueue = jest.fn();
    const scheduler = new GarminPersonalScheduler(
      { garminPersonalConnection: { findMany } } as unknown as PrismaService,
      { enqueue: activityEnqueue } as unknown as GarminPersonalService,
      { enqueue } as unknown as GarminPersonalMetricsService,
    );
    await scheduler.syncWeeklyMetrics();
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          automatic: true,
          metrics: true,
          encryptedCredentials: { not: null },
          status: { not: 'key_required' },
        },
      }),
    );
    expect(enqueue.mock.calls).toEqual([
      [1, { startDate: '2026-03-02', endDate: '2026-03-08' }],
      [2, { startDate: '2026-03-03', endDate: '2026-03-09' }],
    ]);
    expect(activityEnqueue).not.toHaveBeenCalled();
    expect(personalMetricsRange('America/New_York', new Date(), 2)).toEqual({
      startDate: '2026-03-07',
      endDate: '2026-03-08',
    });
  });

  it('ends repeated cooldowns using the persisted budget even after a worker restart', async () => {
    const run = jest
      .fn()
      .mockRejectedValue(new GarminPersonalError('rate_limited', 120000));
    const job = {
      name: PERSONAL_METRICS_JOB,
      data: { rateLimitRetries: MAX_METRICS_RATE_LIMIT_RETRIES - 1 },
      attemptsMade: 0,
      opts: { attempts: 3 },
      updateData: jest.fn(async (data) => {
        job.data = data;
      }),
      moveToDelayed: jest.fn().mockResolvedValue(undefined),
    };
    const worker = () =>
      new GarminPersonalProcessor(
        {} as GarminPersonalService,
        { run } as unknown as GarminPersonalMetricsService,
      );
    await expect(
      worker().process(job as unknown as Job<PersonalJob>, 'lock'),
    ).rejects.toBeInstanceOf(DelayedError);
    expect(job.data.rateLimitRetries).toBe(MAX_METRICS_RATE_LIMIT_RETRIES);
    await expect(
      worker().process(job as unknown as Job<PersonalJob>, 'lock'),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    expect(job.moveToDelayed).toHaveBeenCalledTimes(1);
    expect(job.updateData).toHaveBeenCalledTimes(1);
  });
});
