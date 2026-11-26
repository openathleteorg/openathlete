import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { ConnectorProvider } from '@openathlete/database';
import { ApiEnvSchemaType } from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { GarminProviderService } from 'src/modules/providers-sync/providers/garmin.provider.service';
import { StravaProviderService } from 'src/modules/providers-sync/providers/strava.provider.service';
import { QueueService } from 'src/modules/queue/queue.service';

import { lockActivityImport } from '../helpers/activity-duplicates';
import { ActivityDuplicateService } from './activity-duplicate.service';
import { EventService } from './event.service';
import { ManualFitImportService } from './manual-fit-import.service';

// An ESM package Jest cannot load, pulled in by the FIT import; unused here
jest.mock('@garmin/fitsdk', () => ({}));

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const GPX = readFileSync(
  join(__dirname, '../../../../../../e2e/fixtures/synthetic-run.gpx'),
);
const ATHLETES = 8;
const file = () => ({
  buffer: GPX,
  originalname: 'run.gpx',
  size: GPX.length,
});
const user = (i: number) => ({ userId: 6000 + i }) as AuthUser;

describe('manual imports at the same moment (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: ManualFitImportService;
  let duplicates: ActivityDuplicateService;
  const queue = {
    addActivityProcessingJob: jest.fn().mockResolvedValue(undefined),
  };
  const emitter = { emit: jest.fn() };

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const events = new EventService(
      prisma,
      new CaslAbilityFactory(),
      new EventEmitter2(),
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    duplicates = new ActivityDuplicateService(prisma, events, {} as never);
    service = new ManualFitImportService(
      prisma,
      queue as unknown as QueueService,
      duplicates,
      emitter as unknown as EventEmitter2,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (let i = 0; i < ATHLETES; i++) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO "user" (user_id, email, password, first_name, last_name, updated_at)
         VALUES (${6000 + i}, 'runner${i}@example.test', 'x', 'Runner', '${i}', now())`,
      );
      await prisma.$executeRawUnsafe(
        `INSERT INTO athlete (athlete_id, user_id, updated_at) VALUES (${7000 + i}, ${6000 + i}, now())`,
      );
    }
  });

  // The same run, uploaded by several athletes at once, used to fail to
  // serialize and come back as GPX_CONFLICT
  it('saves every athlete their own copy of the same workout', async () => {
    const results = await Promise.all(
      Array.from({ length: ATHLETES }, (_, i) =>
        service.importGpx(user(i), file(), 'Morning run'),
      ),
    );

    expect(results.every((result) => !result.alreadyImported)).toBe(true);
    expect(await prisma.event.count({ where: { type: 'ACTIVITY' } })).toBe(
      ATHLETES,
    );
  });

  it('keeps one copy when an athlete sends the same file twice at once', async () => {
    const results = await Promise.all([
      service.importGpx(user(0), file(), 'Morning run'),
      service.importGpx(user(0), file(), 'Morning run'),
    ]);

    expect(results.map((result) => result.alreadyImported).sort()).toEqual([
      false,
      true,
    ]);
    expect(await prisma.event.count({ where: { athleteId: 7000 } })).toBe(1);
  });

  it.each([ConnectorProvider.GARMIN, ConnectorProvider.STRAVA])(
    '%s rechecks for the manual file after waiting on the import lock',
    async (provider) => {
      const account = await prisma.providerAccount.create({
        data: { athleteId: 7000, provider, accessToken: 'fixture' },
      });
      const config = new ConfigService<ApiEnvSchemaType, true>();
      const importer =
        provider === ConnectorProvider.GARMIN
          ? new GarminProviderService(prisma, config, {} as never, {} as never)
          : new StravaProviderService(prisma, config, {} as never);
      const activity = {
        externalId: '123',
        name: 'Recorded run',
        sport: 'RUNNING',
        startDate: new Date('2024-05-02T07:00:00Z'),
        endDate: new Date('2024-05-02T07:10:00Z'),
        raw: {
          id: 123,
          manual: true,
          sport_type: 'Run',
          activityType: 'RUNNING',
        },
      };
      // The manual import has acquired the lock when it reaches findDuplicate.
      let markManualLocked!: () => void;
      let markProviderReady!: () => void;
      const manualHasLock = new Promise<void>((resolve) => {
        markManualLocked = resolve;
      });
      const providerAtLock = new Promise<void>((resolve) => {
        markProviderReady = resolve;
      });
      const find = duplicates.findDuplicate.bind(duplicates);
      jest
        .spyOn(duplicates, 'findDuplicate')
        .mockImplementationOnce(async (...args) => {
          markManualLocked();
          await providerAtLock;
          // Keep the lock past Prisma’s default five-second transaction timeout.
          await setTimeout(5250);
          return find(...args);
        });
      const manual = service.importGpx(user(0), file(), 'Morning run');
      await manualHasLock;
      const synced = importer.importActivity(account, activity, async (tx) => {
        markProviderReady();
        await lockActivityImport(tx, account.athleteId);
        return find(account.athleteId, { ...activity, source: provider }, tx);
      });
      const [original, copy] = await Promise.all([manual, synced]);
      expect(copy).toMatchObject({ duplicate: { eventId: original.eventId } });
      expect(await prisma.event.count({ where: { athleteId: 7000 } })).toBe(1);
    },
    20000,
  );

  // The fixture's run starts on 2024-05-02 at 07:00 UTC
  const processedAs = () =>
    queue.addActivityProcessingJob.mock.calls.map((call) => call[2]);
  const notices = () => emitter.emit.mock.calls.length;

  it('processes a run of the last days as new, once', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2024-05-02T18:00:00Z'));

    await service.importGpx(user(0), file(), 'Morning run');
    await service.importGpx(user(0), file(), 'Morning run');

    // The same file again is history: no second notice nor AI summary
    expect(processedAs()).toEqual([false, true]);
    expect(notices()).toBe(1);
  });

  it('imports an older run as history, without a notice', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2024-05-20T18:00:00Z'));

    await service.importGpx(user(0), file(), 'Morning run');

    expect(processedAs()).toEqual([true]);
    expect(notices()).toBe(0);
  });
});
