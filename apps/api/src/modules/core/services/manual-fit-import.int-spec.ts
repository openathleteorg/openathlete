import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { EventEmitter2 } from '@nestjs/event-emitter';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { QueueService } from 'src/modules/queue/queue.service';
import type { ActivityFileService } from 'src/modules/stored-files/activity-file.service';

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
  const queue = {
    addActivityProcessingJob: jest.fn().mockResolvedValue(undefined),
  };
  const emitter = { emit: jest.fn() };
  const files = { keep: jest.fn() };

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
      { getParameters: jest.fn().mockResolvedValue(null) } as never,
      {} as never,
    );
    service = new ManualFitImportService(
      prisma,
      queue as unknown as QueueService,
      new ActivityDuplicateService(prisma, events, {} as never),
      emitter as unknown as EventEmitter2,
      files as unknown as ActivityFileService,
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

  it('keeps the uploaded file, as the athlete sent it', async () => {
    await service.importGpx(user(0), file(), 'Morning run');

    const { eventActivityId } = await prisma.eventActivity.findFirstOrThrow();
    expect(files.keep.mock.calls).toEqual([
      [eventActivityId, { bytes: GPX, format: 'GPX', source: null }],
    ]);
  });

  it('keeps the files of an archive, but not one converted from another format', async () => {
    const archived = { bytes: GPX, format: 'GPX', name: 'Run' } as const;
    await service.importRecorded(7000, { ...archived, converted: true });
    expect(await prisma.event.count({ where: { athleteId: 7000 } })).toBe(1);
    expect(files.keep).not.toHaveBeenCalled();

    await service.importRecorded(7001, archived);
    expect(files.keep).toHaveBeenCalledTimes(1);
  });

  describe('Apple Health workouts', () => {
    const workoutId = '3F2504E0-4F89-41D3-9A0C-0305E82C3301';
    const points = Array.from(
      { length: 61 },
      (_, i) =>
        `<Trackpoint><Time>${new Date(Date.parse('2024-05-02T07:00:00Z') + i * 10000).toISOString()}</Time><Position><LatitudeDegrees>${48.85 + i * 0.0003}</LatitudeDegrees><LongitudeDegrees>2.35</LongitudeDegrees></Position><HeartRateBpm><Value>${140 + (i % 5)}</Value></HeartRateBpm></Trackpoint>`,
    ).join('');
    const TCX = Buffer.from(
      `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Running"><Id>2024-05-02T07:00:00Z</Id><Lap StartTime="2024-05-02T07:00:00Z"><TotalTimeSeconds>600</TotalTimeSeconds><Track>${points}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`,
    );
    const workout = () => ({
      buffer: TCX,
      originalname: 'workout.tcx',
      size: TCX.length,
    });

    it('saves the workout under Apple Health and its HealthKit id, once', async () => {
      const first = await service.importAppleHealth(
        user(0),
        workout(),
        'Morning run',
        'RUNNING' as never,
        workoutId,
      );
      const again = await service.importAppleHealth(
        user(0),
        workout(),
        'Morning run',
        'RUNNING' as never,
        workoutId,
      );

      expect([first.alreadyImported, again.alreadyImported]).toEqual([
        false,
        true,
      ]);
      const activity = await prisma.eventActivity.findFirstOrThrow({
        include: { event: true },
      });
      expect(activity).toMatchObject({
        provider: 'APPLE_HEALTH',
        externalId: `apple-health:7000:${workoutId.toLowerCase()}`,
        sport: 'RUNNING',
        movingTime: 600,
        event: { athleteId: 7000, name: 'Morning run' },
      });
      expect(activity.averageHeartrate).toBeGreaterThan(139);
      // Written by our app on the phone: no original to keep
      expect(files.keep).not.toHaveBeenCalled();
    });

    it('refuses a workout already synced from another source', async () => {
      await prisma.event.create({
        data: {
          athleteId: 7000,
          type: 'ACTIVITY',
          name: 'Strava run',
          startDate: new Date('2024-05-02T07:00:30Z'),
          endDate: new Date('2024-05-02T07:10:30Z'),
          activity: {
            create: {
              sport: 'RUNNING',
              provider: 'STRAVA',
              externalId: '987654',
              movingTime: 600,
              distance: 2000,
              elevationGain: 0,
              averageSpeed: 3.3,
              maxSpeed: 4,
            },
          },
        },
      });

      await expect(
        service.importAppleHealth(
          user(0),
          workout(),
          'Morning run',
          'RUNNING' as never,
          workoutId,
        ),
      ).rejects.toThrow('TCX_DUPLICATE_TIME');
      expect(await prisma.event.count({ where: { athleteId: 7000 } })).toBe(1);
    });
  });
});
