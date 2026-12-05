import { DelayedError, Job, UnrecoverableError } from 'bullmq';

import { garminPersonalMetricsSyncSchema } from '@openathlete/shared';

import { PrismaService } from '../../prisma/services/prisma.service';
import { GarminPersonalError } from './garmin-personal-client';
import {
  GarminPersonalMetricsService,
  PERSONAL_METRICS_JOB,
  personalMetricsRange,
} from './garmin-personal-metrics-service';
import {
  GarminPersonalProcessor,
  GarminPersonalScheduler,
} from './garmin-personal-processor';
import { GarminPersonalService, PersonalJob } from './garmin-personal-service';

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
    const data: PersonalJob = {
      connectionId: 12,
      version: 3,
      startDate: '2026-01-01',
      endDate: '2026-01-07',
    };
    expect(await processor.process({ data } as Job<PersonalJob>)).toEqual({
      imported: 1,
    });
    expect(run).toHaveBeenCalledWith(data);
  });
  it('does not retry a rejected key but preserves transient failures for BullMQ retries', async () => {
    const run = jest
      .fn()
      .mockRejectedValueOnce(new GarminPersonalError('key_required'))
      .mockRejectedValueOnce(new GarminPersonalError('rate_limited'));
    const processor = new GarminPersonalProcessor(
      {
        run,
      } as unknown as GarminPersonalService,
      {} as GarminPersonalMetricsService,
    );
    await expect(
      processor.process({ data: {} } as Job<PersonalJob>),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    await expect(
      processor.process({ data: {} } as Job<PersonalJob>),
    ).rejects.toMatchObject({ code: 'rate_limited' });
  });
  it('pulls seven UTC days only for opted-in accounts and continues after one enqueue failure', async () => {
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
    expect(healthEnqueue).toHaveBeenCalledWith(1, {
      startDate: '2025-12-26',
      endDate: '2026-01-01',
    });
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
  });
});
