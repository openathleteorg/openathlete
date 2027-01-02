import { createHmac } from 'node:crypto';

import { ConfigService } from '@nestjs/config';

import type { ApiEnvSchemaType } from '@openathlete/shared';

import { ActivityFileParserService } from '../../core/helpers/activity-file-parser.service';
import { PrismaService } from '../../prisma/services/prisma.service';
import { QueueService } from '../../queue/queue.service';
import { SuuntoProviderService } from './suunto.provider.service';

// The FIT SDK is ESM, which Jest cannot load
jest.mock('../../core/helpers/activity-file-parser.service', () => ({
  ActivityFileParserService: class {},
}));

function jwt(claims: Record<string, unknown>): string {
  const part = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'none' })}.${part(claims)}.signature`;
}

function setup(env: Record<string, string> = {}) {
  const prisma = {
    eventActivity: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
    event: { update: jest.fn().mockResolvedValue({}) },
    providerAccount: {
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn(({ where, data }) =>
        Promise.resolve({ ...where, ...data, importMetricsEnabled: true }),
      ),
    },
  };
  const queue = {
    addSuuntoWorkoutJob: jest.fn(),
    addSuuntoMetricsJob: jest.fn(),
    addSuuntoTitlesJob: jest.fn(),
  };
  const config = { get: (key: string) => env[key] };
  const service = new SuuntoProviderService(
    prisma as unknown as PrismaService,
    config as unknown as ConfigService<ApiEnvSchemaType, true>,
    queue as unknown as QueueService,
    {} as ActivityFileParserService,
  );
  return { service, prisma, queue };
}

describe('SuuntoProviderService webhooks', () => {
  it('accepts the body signed with the notification secret only', () => {
    const { service } = setup({ SUUNTO_WEBHOOK_SECRET: 'secret' });
    const body = Buffer.from('{"type":"WORKOUT_CREATED"}');
    const signature = createHmac('sha256', 'secret').update(body).digest('hex');

    expect(service.verifyWebhookSignature(body, signature)).toBe(true);
    expect(service.verifyWebhookSignature(body, 'ab'.repeat(32))).toBe(false);
    expect(service.verifyWebhookSignature(body, undefined)).toBe(false);
    // Nothing can be checked without the secret
    expect(setup().service.verifyWebhookSignature(body, signature)).toBe(false);
  });

  it('queues a workout instead of fetching it within the 2 seconds', async () => {
    const { service, queue } = setup();

    await service.handleWebhook({
      type: 'WORKOUT_CREATED',
      username: 'johndoe123',
      workout: { workoutKey: '67604889401b942184624cb8' },
    });

    expect(queue.addSuuntoWorkoutJob).toHaveBeenCalledWith(
      'johndoe123',
      '67604889401b942184624cb8',
    );
  });

  it('reads the key of legacy form notifications', async () => {
    const { service, queue } = setup();

    await service.handleWebhook({
      type: '',
      username: 'johndoe123',
      workoutid: '67604889401b942184624cb8',
    });

    expect(queue.addSuuntoWorkoutJob).toHaveBeenCalled();
  });

  it('syncs the days of 24/7 samples rather than saving them as the day', async () => {
    const { service, prisma, queue } = setup();
    prisma.providerAccount.findFirst.mockResolvedValue({
      providerAccountId: 9,
      importMetricsEnabled: true,
    });

    await service.handleWebhook({
      type: 'SUUNTO_247_ACTIVITY_CREATED',
      username: 'johndoe123',
      samples: [
        {
          timestamp: new Date(Date.now() - 3600_000).toISOString(),
          entryData: { HR: 71, StepCount: 169 },
        },
      ],
    });

    const [accountId, from] = queue.addSuuntoMetricsJob.mock.calls[0];
    expect(accountId).toBe(9);
    // From the day before the sample
    expect(Date.now() - from).toBeGreaterThan(24 * 3600_000);
  });

  it('finds an account saved without its username from the token user claim', async () => {
    const { service, prisma, queue } = setup();
    prisma.providerAccount.findMany.mockResolvedValue([
      { providerAccountId: 4, accessToken: jwt({ user: 'someone' }) },
      { providerAccountId: 5, accessToken: jwt({ user: 'johndoe123' }) },
    ]);

    await service.handleWebhook({
      type: 'SUUNTO_247_SLEEP_CREATED',
      username: 'johndoe123',
      samples: [{ timestamp: new Date().toISOString(), entryData: {} }],
    });

    expect(prisma.providerAccount.update).toHaveBeenCalledWith({
      where: { providerAccountId: 5 },
      data: { externalUserId: 'johndoe123' },
    });
    expect(queue.addSuuntoMetricsJob.mock.calls[0][0]).toBe(5);
  });

  describe('titles written in the Suunto app after the import', () => {
    const account = {
      providerAccountId: 7,
      athleteId: 3,
      status: 'active',
      importActivitiesEnabled: true,
    };
    const workout = {
      workoutKey: '67604889401b942184624cb8',
      activityId: 22,
      startTime: Date.now() - 3600_000,
      totalTime: 1800,
      totalDistance: 5000,
      description: 'Heldenkreuz',
    };

    it('looks again when Suunto notifies a workout already saved', async () => {
      const { service, prisma, queue } = setup();
      prisma.providerAccount.findFirst.mockResolvedValue(account);
      prisma.eventActivity.findFirst.mockResolvedValue({ eventActivityId: 1 });

      await service.processWorkoutNotification(
        'johndoe123',
        workout.workoutKey,
      );

      expect(queue.addSuuntoTitlesJob).toHaveBeenCalledWith(7, 60_000);
    });

    it('names an activity still called after its sport', async () => {
      const { service, prisma } = setup();
      prisma.providerAccount.findUnique.mockResolvedValue(account);
      prisma.eventActivity.findMany.mockResolvedValue([
        {
          externalId: workout.workoutKey,
          eventId: 11,
          event: { name: 'Trail running' },
        },
      ]);
      const list = jest.spyOn(service, 'importActivities').mockResolvedValue([
        {
          externalId: workout.workoutKey,
          name: 'Heldenkreuz',
          startDate: new Date(workout.startTime),
          endDate: new Date(workout.startTime + 1800_000),
          sport: 'TRAIL_RUNNING',
          raw: workout,
        },
      ]);

      await service.refreshTitles(7);

      expect(list).toHaveBeenCalledTimes(1);
      expect(prisma.event.update).toHaveBeenCalledWith({
        where: { eventId: 11 },
        data: { name: 'Heldenkreuz' },
      });
    });

    it('looks once a day, for every account that imports activities', async () => {
      const { service, prisma, queue } = setup({
        ENABLE_ACTIVITY_IMPORT: true as unknown as string,
      });
      prisma.providerAccount.findMany.mockResolvedValue([
        { providerAccountId: 7 },
        { providerAccountId: 8 },
      ]);

      await service.queueDailyTitles();

      expect(queue.addSuuntoTitlesJob).toHaveBeenCalledTimes(2);
      expect(queue.addSuuntoTitlesJob).toHaveBeenCalledWith(7, 60_000);
    });

    it('spares the quota when every recent activity has its title', async () => {
      const { service, prisma } = setup();
      prisma.providerAccount.findUnique.mockResolvedValue(account);
      prisma.eventActivity.findMany.mockResolvedValue([
        { event: { name: 'Vestbichel' } },
      ]);
      const list = jest.spyOn(service, 'importActivities');

      await service.refreshTitles(7);

      expect(list).not.toHaveBeenCalled();
      expect(prisma.event.update).not.toHaveBeenCalled();
    });
  });
});
