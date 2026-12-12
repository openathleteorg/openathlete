import { Job } from 'bullmq';

import { SportType } from '@openathlete/database';

import { accountFixtureSql } from '../../auth/services/account-deletion.fixture';
import { GarminActivitySummary } from '../../core/types/connector';
import { PrismaService } from '../../prisma/services/prisma.service';
import { ImportedActivity } from '../../providers-sync/base/provider-import.interface';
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
});
