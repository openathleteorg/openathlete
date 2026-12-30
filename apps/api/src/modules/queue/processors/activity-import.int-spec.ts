import axios, { AxiosError, AxiosHeaders } from 'axios';
import { Job } from 'bullmq';

import { ProviderAccount, SportType } from '@openathlete/database';

import { accountFixtureSql } from '../../auth/services/account-deletion.fixture';
import { GarminActivitySummary } from '../../core/types/connector';
import { PrismaService } from '../../prisma/services/prisma.service';
import { ImportedActivity } from '../../providers-sync/base/provider-import.interface';
import {
  concept2Activity,
  concept2ResultSchema,
} from '../../providers-sync/mapping/concept2.mapper';
import { Concept2ProviderService } from '../../providers-sync/providers/concept2.provider.service';
import { toImportedGarminActivity } from '../../providers-sync/providers/garmin.provider.service';
import { ActivityImportJobData } from '../queue.service';
import { ActivityImportProcessor } from './activity-import.processor';

// The FIT SDK and the other providers' SDKs are ESM, which Jest cannot load.
// Garmin saves an activity from its summary alone: its real service is used
jest.mock('../../core/helpers/activity-file-parser.service', () => ({
  ActivityFileParserService: class {},
}));
jest.mock('../../providers-sync/providers', () => ({
  GarminProviderService: jest.requireActual(
    '../../providers-sync/providers/garmin.provider.service',
  ).GarminProviderService,
  CorosProviderService: class {},
  PolarProviderService: class {},
  StravaProviderService: class {},
  SuuntoProviderService: class {},
}));
jest.mock('../../core/services/activity-duplicate.service', () => ({
  ActivityDuplicateService: class {},
}));
jest.mock(
  '../../providers-sync/activity-description/activity-description.service',
  () => ({ ActivityDescriptionService: class {}, AFTER_DUPLICATE_DELAY_MS: 0 }),
);

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const ATHLETE_ID = 2001;

/** A Garmin activity as its webhook or backfill sends it */
const summary = (activityId: number, activityType: string, hour: number) =>
  toImportedGarminActivity({
    activityId: String(activityId),
    summaryId: String(activityId),
    activityName: activityType,
    activityType,
    startTimeOffsetInSeconds: 0,
    startTimeInSeconds:
      Date.parse(`2026-11-10T${String(hour).padStart(2, '0')}:00:00Z`) / 1000,
    durationInSeconds: 1800,
    distanceInMeters: 3000,
  } as GarminActivitySummary) as ImportedActivity;

describe('ActivityImportProcessor sport filter (PostgreSQL)', () => {
  let prisma: PrismaService;
  let processor: ActivityImportProcessor;
  let providerAccountId: number;
  const queue = { addActivityProcessingJob: jest.fn() };

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const { GarminProviderService } = jest.requireActual(
      '../../providers-sync/providers/garmin.provider.service',
    );
    const garmin = new GarminProviderService(
      prisma,
      { get: () => undefined },
      queue,
      {},
    );
    processor = new ActivityImportProcessor(
      prisma,
      {} as never,
      garmin,
      {} as never,
      {} as never,
      {} as never,
      queue as never,
      { findDuplicate: jest.fn().mockResolvedValue(null) } as never,
      {} as never,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
    await prisma.providerSkippedImport.deleteMany();
    const account = await prisma.providerAccount.findFirstOrThrow({
      where: { athleteId: ATHLETE_ID, provider: 'GARMIN' },
    });
    providerAccountId = account.providerAccountId;
    await prisma.providerAccount.update({
      where: { providerAccountId },
      data: { excludedSports: [SportType.WALK, SportType.SOCCER] },
    });
    queue.addActivityProcessingJob.mockReset();
  });

  const run = (activity: ReturnType<typeof summary>, bulkImport = false) =>
    processor.process({
      data: { providerAccountId, activity, bulkImport },
      updateProgress: jest.fn(),
    } as unknown as Job<ActivityImportJobData>);

  const garminActivities = () =>
    prisma.eventActivity.findMany({
      where: { provider: 'GARMIN', event: { athleteId: ATHLETE_ID } },
      select: { externalId: true, sport: true },
      orderBy: { externalId: 'asc' },
    });

  it('saves the sports it lets through and leaves out the excluded ones', async () => {
    await run(summary(901, 'WALKING', 7));
    await run(summary(902, 'RUNNING', 9));
    await run(summary(903, 'WALKING', 11), true);

    expect(await garminActivities()).toEqual([
      { externalId: '902', sport: SportType.RUNNING },
    ]);

    // A webhook retry or the next sync counts the same activity once
    await run(summary(901, 'WALKING', 7));
    const skipped = await prisma.providerSkippedImport.findMany({
      where: { providerAccountId },
      select: { externalId: true, sport: true },
      orderBy: { externalId: 'asc' },
    });
    expect(skipped).toEqual([
      { externalId: '901', sport: SportType.WALK },
      { externalId: '903', sport: SportType.WALK },
    ]);
  });

  it('keeps and updates what was saved before the sport was excluded', async () => {
    await prisma.providerAccount.update({
      where: { providerAccountId },
      data: { excludedSports: [] },
    });
    await run(summary(904, 'WALKING', 7));
    await prisma.providerAccount.update({
      where: { providerAccountId },
      data: { excludedSports: [SportType.WALK] },
    });

    await run(summary(904, 'WALKING', 7));

    expect(await garminActivities()).toEqual([
      { externalId: '904', sport: SportType.WALK },
    ]);
    expect(
      await prisma.providerSkippedImport.count({
        where: { providerAccountId },
      }),
    ).toBe(0);
  });

  it('saves a Concept2 summary once when its FIT file is unavailable', async () => {
    const account = await prisma.providerAccount.update({
      where: { providerAccountId },
      data: { provider: 'CONCEPT2' },
    });
    const concept2 = new Concept2ProviderService(
      prisma,
      {} as never,
      queue as never,
      {} as never,
    );
    jest.spyOn(concept2, 'getValidAccessToken').mockResolvedValue('token');
    const request = jest.spyOn(axios, 'get').mockRejectedValue(
      new AxiosError('No FIT file', undefined, undefined, undefined, {
        data: '',
        status: 404,
        statusText: 'Not Found',
        headers: {},
        config: { headers: new AxiosHeaders() },
      }),
    );
    try {
      const activity = concept2Activity(
        concept2ResultSchema.parse({
          id: 7001,
          date: '2026-11-10 09:00:00',
          date_utc: '2026-11-10 09:00:00',
          type: 'skierg',
          distance: 3000,
          time: 18000,
        }),
        'UTC',
      );
      expect((await concept2.importActivity(account, activity)).created).toBe(
        true,
      );
      expect((await concept2.importActivity(account, activity)).created).toBe(
        false,
      );
      expect(
        await prisma.eventActivity.findMany({
          where: { externalId: 'concept2-7001' },
          select: { provider: true, sport: true, distance: true },
        }),
      ).toEqual([
        { provider: 'CONCEPT2', sport: SportType.NORDIC_SKI, distance: 3000 },
      ]);
      // The file is asked for again: it may exist by the next import
      expect(request).toHaveBeenCalledTimes(2);
    } finally {
      request.mockRestore();
    }
  });

  it('imports a new Concept2 webhook result for the linked athlete', async () => {
    const account = await prisma.providerAccount.update({
      where: { providerAccountId },
      data: { provider: 'CONCEPT2', externalUserId: '123', excludedSports: [] },
    });
    let imported: ImportedActivity | undefined;
    const webhookQueue = {
      addConcept2NotificationJob: jest.fn(),
      addActivityImportJobs: jest.fn(
        async (_account: ProviderAccount, activities: ImportedActivity[]) => {
          imported = activities[0];
        },
      ),
      addActivityProcessingJob: jest.fn(),
    };
    const concept2 = new Concept2ProviderService(
      prisma,
      {} as never,
      webhookQueue as never,
      {} as never,
    );
    jest.spyOn(concept2, 'getValidAccessToken').mockResolvedValue('token');
    const request = jest
      .spyOn(axios, 'get')
      .mockResolvedValueOnce({
        data: {
          data: {
            id: 7002,
            user_id: 123,
            date: '2026-11-10 09:00:00',
            date_utc: '2026-11-10 09:00:00',
            type: 'skierg',
            distance: 3000,
            time: 18000,
          },
        },
      })
      .mockRejectedValueOnce(
        new AxiosError('No FIT file', undefined, undefined, undefined, {
          data: '',
          status: 404,
          statusText: 'Not Found',
          headers: {},
          config: { headers: new AxiosHeaders() },
        }),
      );
    try {
      const notification = {
        providerAccountId,
        userId: '123',
        resultId: '7002',
      };
      await concept2.handleWebhook({
        data: { type: 'result-added', result: { id: 7002, user_id: 123 } },
      });
      expect(webhookQueue.addConcept2NotificationJob).toHaveBeenCalledWith(
        notification,
      );
      await concept2.processNotification(notification);
      expect(webhookQueue.addActivityImportJobs).toHaveBeenCalledWith(account, [
        expect.objectContaining({ externalId: 'concept2-7002' }),
      ]);
      if (!imported) throw new Error('Concept2 activity was not queued');
      const importer = new ActivityImportProcessor(
        prisma,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        webhookQueue as never,
        { findDuplicate: jest.fn().mockResolvedValue(null) } as never,
        concept2,
      );
      await importer.process({
        data: { providerAccountId, activity: imported },
        updateProgress: jest.fn(),
      } as unknown as Job<ActivityImportJobData>);
      expect(
        await prisma.eventActivity.findFirst({
          where: {
            externalId: 'concept2-7002',
            event: { athleteId: ATHLETE_ID },
          },
          select: { provider: true, sport: true, distance: true },
        }),
      ).toEqual({
        provider: 'CONCEPT2',
        sport: SportType.NORDIC_SKI,
        distance: 3000,
      });
      expect(webhookQueue.addActivityProcessingJob).toHaveBeenCalledTimes(1);
    } finally {
      request.mockRestore();
    }
  });
});
