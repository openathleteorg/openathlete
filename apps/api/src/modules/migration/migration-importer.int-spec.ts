import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { EventEmitter2 } from '@nestjs/event-emitter';

import { MetricType, MigrationSource } from '@openathlete/database';
import {
  METRIC_TYPE,
  SPORT_TYPE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { ActivityDuplicateService } from 'src/modules/core/services/activity-duplicate.service';
import { EventService } from 'src/modules/core/services/event.service';
import { ManualFitImportService } from 'src/modules/core/services/manual-fit-import.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { type MigrationBundle, emptyBundle } from './bundle';
import {
  type ImportTarget,
  MigrationImporterService,
} from './migration-importer.service';

// An ESM package Jest cannot load, pulled in by the FIT import; unused here
jest.mock('@garmin/fitsdk', () => ({}));

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const INTERVALS = [
  {
    stepType: WORKOUT_STEP_TYPE.REPEAT,
    targets: [],
    repeatBlock: {
      repetitions: 4,
      childSteps: [
        {
          stepType: WORKOUT_STEP_TYPE.INTERVAL_ACTIVE,
          durationType: WORKOUT_DURATION_TYPE.TIME,
          durationValue: 300,
          targets: [
            {
              targetType: WORKOUT_TARGET_TYPE.POWER,
              targetValue: 1.05,
              metricType: METRIC_TYPE.FTP_CYCLING,
            },
          ],
        },
        {
          stepType: WORKOUT_STEP_TYPE.INTERVAL_REST,
          durationType: WORKOUT_DURATION_TYPE.TIME,
          durationValue: 180,
          targets: [],
        },
      ],
    },
  },
];

describe('MigrationImporterService (PostgreSQL)', () => {
  let prisma: PrismaService;
  let importer: MigrationImporterService;
  let emitter: { emit: jest.Mock };

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const events = new EventService(
      prisma,
      new CaslAbilityFactory(),
      new EventEmitter2(),
      {} as never,
      {} as never,
      { deleteExportsForWorkout: jest.fn() } as never,
      { getParameters: jest.fn().mockResolvedValue(null) } as never,
      {} as never,
    );
    const recordings = new ManualFitImportService(
      prisma,
      { addActivityProcessingJob: jest.fn() } as never,
      new ActivityDuplicateService(prisma, events),
    );
    emitter = { emit: jest.fn() };
    importer = new MigrationImporterService(
      prisma,
      events,
      recordings,
      emitter as never,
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
  });

  /** A coach and the athlete they follow, in Paris */
  async function coachAndAthlete() {
    const athlete = await prisma.user.create({
      data: {
        email: 'athlete@example.com',
        password: 'hash',
        firstName: 'Ath',
        lastName: 'Lete',
        timeZone: 'Europe/Paris',
        athlete: { create: {} },
      },
      select: { userId: true, athlete: { select: { athleteId: true } } },
    });
    const coach = await prisma.user.create({
      data: {
        email: 'coach@example.com',
        password: 'hash',
        firstName: 'Co',
        lastName: 'Ach',
        athlete: { create: {} },
      },
      select: { userId: true, athlete: { select: { athleteId: true } } },
    });
    const athleteId = athlete.athlete!.athleteId;
    await prisma.coachAthlete.create({
      data: { userId: coach.userId, athleteId },
    });
    const user: AuthUser = {
      userId: coach.userId,
      email: 'coach@example.com',
      athlete: coach.athlete,
      coachAthletes: [{ athleteId }],
      clubMemberships: [],
    };
    return { user, athleteId };
  }

  async function newImport(target: Omit<ImportTarget, 'migrationImportId'>) {
    const row = await prisma.migrationImport.create({
      data: {
        source: target.source,
        userId: target.user.userId,
        athleteId: target.athleteId,
      },
    });
    return { ...target, migrationImportId: row.migrationImportId };
  }

  function bundle(): MigrationBundle {
    return {
      ...emptyBundle(),
      folders: [
        { externalId: 'f:bike', name: 'Bike' },
        { externalId: 'f:bike/vo2', name: 'VO2', parentExternalId: 'f:bike' },
      ],
      templates: [
        {
          externalId: 't:1',
          folderExternalId: 'f:bike/vo2',
          name: '4 x 5 min',
          sport: SPORT_TYPE.CYCLING,
          steps: INTERVALS,
          plannedDuration: 3600,
        },
      ],
      sessions: [
        {
          externalId: 's:1',
          date: '2026-12-08',
          name: 'VO2 max',
          description: 'Coach: stay seated',
          sport: SPORT_TYPE.CYCLING,
          steps: INTERVALS,
          plannedDuration: 3600,
        },
        {
          externalId: 's:2',
          date: '2026-12-10',
          time: '07:30',
          name: 'Easy run',
          sport: SPORT_TYPE.RUNNING,
          steps: [],
          plannedDistance: 8000,
        },
      ],
      metrics: [
        { type: MetricType.WEIGHT, date: '2026-11-30', value: 70.5 },
        { type: MetricType.WEIGHT, date: '2026-12-01', value: 70.2 },
      ],
      warnings: [
        { code: 'ramp_as_range', where: 'a.zwo', detail: '0.5-0.7' },
        { code: 'ramp_as_range', where: 'b.zwo' },
      ],
      unreadable: [{ file: 'notes.txt', reason: 'unsupported_type' }],
    };
  }

  it('previews, imports into the athlete and the library, and skips what exists', async () => {
    const { user, athleteId } = await coachAndAthlete();
    // A value the athlete already has wins over the import
    await prisma.athleteMetric.create({
      data: {
        athleteId,
        type: MetricType.WEIGHT,
        date: new Date('2026-12-01T00:00:00Z'),
        value: 71,
      },
    });
    const target = await newImport({
      source: MigrationSource.TRAININGPEAKS,
      user,
      athleteId,
    });

    const preview = await importer.preview(target, bundle());
    expect(preview).toMatchObject({
      folders: { new: 2, existing: 0 },
      templates: { new: 1, existing: 0 },
      sessions: { new: 2, existing: 0 },
      metrics: { new: 1, existing: 1 },
      firstDate: '2026-12-08',
      lastDate: '2026-12-10',
      unreadableCount: 1,
    });
    expect(preview.warnings).toEqual([
      {
        code: 'ramp_as_range',
        count: 2,
        examples: ['a.zwo: 0.5-0.7', 'b.zwo'],
      },
    ]);

    const report = await importer.import(target, bundle());
    expect(report.created).toEqual({
      folders: 2,
      templates: 1,
      sessions: 2,
      metrics: 1,
      activities: 0,
    });
    expect(report.failed).toEqual([]);
    // The sessions were created before the thresholds: their load is
    // estimated again
    expect(emitter.emit).toHaveBeenCalledWith(
      'athlete.planned-load-inputs-changed',
      expect.objectContaining({ payload: { athleteId } }),
    );

    // Sessions: in the athlete's calendar, at local noon or their own time
    const sessions = await prisma.event.findMany({
      where: { athleteId },
      orderBy: { startDate: 'asc' },
      include: { training: { include: { workout: true } } },
    });
    expect(sessions.map((s) => s.startDate.toISOString())).toEqual([
      '2026-12-08T11:00:00.000Z',
      '2026-12-10T06:30:00.000Z',
    ]);
    expect(sessions[0].createdById).toBe(user.userId);
    expect(sessions[0].training?.workout).not.toBeNull();
    expect(sessions[1].training?.goalDistance).toBe(8000);

    // Library: a template of no athlete, in the nested folder
    const template = await prisma.eventTemplate.findFirstOrThrow({
      include: { folder: { include: { parentFolder: true } }, event: true },
    });
    expect(template.userId).toBe(user.userId);
    expect(template.event.athleteId).toBeNull();
    expect(template.folder?.name).toBe('VO2');
    expect(template.folder?.parentFolder?.name).toBe('Bike');
    const steps = await prisma.workoutStep.count();
    // 1 repeat + 2 children, for the session and for the template
    expect(steps).toBe(6);

    // Run again: nothing created twice
    const again = await newImport({
      source: MigrationSource.TRAININGPEAKS,
      user,
      athleteId,
    });
    const second = await importer.import(again, bundle());
    expect(second.created).toEqual({
      folders: 0,
      templates: 0,
      sessions: 0,
      metrics: 0,
      activities: 0,
    });
    expect(second.skipped).toEqual({
      folders: 2,
      templates: 1,
      sessions: 2,
      metrics: 2,
      activities: 0,
    });
    expect(await prisma.event.count({ where: { athleteId } })).toBe(2);
  });

  it('imports a percentage session for an athlete with no threshold yet', async () => {
    const { user, athleteId } = await coachAndAthlete();
    const target = await newImport({
      source: MigrationSource.INTERVALS_ICU,
      user,
      athleteId,
    });

    const report = await importer.import(target, bundle());

    expect(report.failed).toEqual([]);
    expect(
      await prisma.workoutStepTarget.findMany({
        where: {
          step: {
            repeatParent: {
              step: { workout: { eventTraining: { event: { athleteId } } } },
            },
          },
        },
        select: { metricType: true, targetValue: true },
      }),
    ).toEqual([{ metricType: 'FTP_CYCLING', targetValue: 1.05 }]);
  });

  it('undoes an import: what it created goes, the rest stays', async () => {
    const { user, athleteId } = await coachAndAthlete();
    const target = await newImport({
      source: MigrationSource.TRAININGPEAKS,
      user,
      athleteId,
    });
    await importer.import(target, bundle());

    // The coach files a template of their own in an imported folder
    const folder = await prisma.eventTemplateFolder.findFirstOrThrow({
      where: { name: 'Bike' },
    });
    const own = await prisma.event.create({
      data: {
        name: 'Mine',
        type: 'TRAINING',
        startDate: new Date(),
        endDate: new Date(),
        training: { create: { sport: SPORT_TYPE.CYCLING } },
      },
    });
    await prisma.eventTemplate.create({
      data: {
        userId: user.userId,
        eventId: own.eventId,
        folderId: folder.eventTemplateFolderId,
      },
    });
    // And deletes one imported session by hand
    const [first] = await prisma.event.findMany({ where: { athleteId } });
    await prisma.migrationItem.deleteMany({
      where: { eventId: first.eventId },
    });
    await prisma.eventTraining.delete({ where: { eventId: first.eventId } });
    await prisma.event.delete({ where: { eventId: first.eventId } });

    const removed = await importer.undo(target.migrationImportId);

    // 2 folders, 1 template, 2 sessions and 2 metrics, less the session
    // deleted by hand
    expect(removed).toBe(6);
    expect(await prisma.event.count({ where: { athleteId } })).toBe(0);
    expect(await prisma.athleteMetric.count({ where: { athleteId } })).toBe(0);
    expect(await prisma.migrationItem.count()).toBe(0);
    // The folder holding the coach's own template stays; the empty one goes
    expect(
      (await prisma.eventTemplateFolder.findMany()).map((f) => f.name),
    ).toEqual(['Bike']);
    expect(await prisma.eventTemplate.count()).toBe(1);
  });

  it('asks for the power load again when an import brings or removes an FTP', async () => {
    const { user, athleteId } = await coachAndAthlete();
    const target = await newImport({
      source: MigrationSource.FILES,
      user,
      athleteId,
    });
    const ftpEvents = () =>
      emitter.emit.mock.calls.filter(
        ([slug]) => slug === 'athlete.ftp-changed',
      );

    await importer.import(target, bundle());
    expect(ftpEvents()).toHaveLength(0);

    await importer.import(target, {
      ...emptyBundle(),
      metrics: [
        { type: MetricType.FTP_CYCLING, date: '2026-11-30', value: 250 },
      ],
    });
    expect(ftpEvents()).toHaveLength(1);

    await importer.undo(target.migrationImportId);
    expect(ftpEvents()).toHaveLength(2);
    expect(ftpEvents()[1][1]).toMatchObject({ payload: { athleteId } });
  });

  it('imports a library alone, its dated plan as a plan of the library', async () => {
    const { user } = await coachAndAthlete();
    const target = await newImport({
      source: MigrationSource.FILES,
      user,
      athleteId: null,
      planName: 'Marathon block',
    });
    expect((await importer.preview(target, bundle())).sessions).toEqual({
      new: 2,
      existing: 0,
    });
    const report = await importer.import(target, bundle());
    expect(report.created).toEqual({
      folders: 2,
      templates: 1,
      sessions: 2,
      metrics: 0,
      activities: 0,
    });
    const plans = await prisma.trainingPlanTemplate.findMany();
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({
      userId: user.userId,
      name: 'Marathon block',
      weeks: 1,
    });
    const [week] = (
      plans[0].content as {
        cycles: {
          weeks: { sessions: { dayOfWeek: number; name: string }[] }[];
        }[];
      }
    ).cycles[0].weeks;
    // Tuesday and Thursday of the week starting Monday 7 December
    expect(week.sessions.map((s) => [s.dayOfWeek, s.name])).toEqual([
      [2, 'VO2 max'],
      [4, 'Easy run'],
    ]);
    expect(
      await prisma.event.count({ where: { athleteId: { not: null } } }),
    ).toBe(0);

    // Sent again: the same plan, not a copy
    const again = await newImport({ ...target, planName: 'Marathon block' });
    expect((await importer.preview(again, bundle())).sessions).toEqual({
      new: 0,
      existing: 2,
    });
    expect((await importer.import(again, bundle())).skipped.sessions).toBe(2);
    expect(await prisma.trainingPlanTemplate.count()).toBe(1);

    await importer.undo(target.migrationImportId);
    expect(await prisma.trainingPlanTemplate.count()).toBe(0);
  });

  it('lists an item it could not create, and goes on', async () => {
    const { user, athleteId } = await coachAndAthlete();
    const target = await newImport({
      source: MigrationSource.TRAININGPEAKS,
      user,
      athleteId,
    });
    const broken = bundle();
    broken.templates.unshift({
      externalId: 't:bad',
      name: 'Bad',
      sport: SPORT_TYPE.CYCLING,
      // Repeats hold one level only
      steps: [
        {
          stepType: WORKOUT_STEP_TYPE.REPEAT,
          targets: [],
          repeatBlock: { repetitions: 2, childSteps: INTERVALS },
        },
      ],
    });
    const report = await importer.import(target, broken);
    expect(report.failed).toEqual([
      expect.objectContaining({ kind: 'TEMPLATE', externalId: 't:bad' }),
    ]);
    expect(report.created.templates).toBe(1);
  });

  it('imports recorded activities once, and undoes them', async () => {
    const { user, athleteId } = await coachAndAthlete();
    const tcx = readFileSync(
      join(__dirname, '../../../../../e2e/fixtures/synthetic-run.tcx'),
    );
    const activities: MigrationBundle = {
      ...emptyBundle(),
      activities: [
        {
          externalId: 'a:run',
          path: 'export.zip/activities/1.tcx',
          format: 'TCX',
          name: 'Morning run',
          description: 'Easy',
        },
        {
          externalId: 'a:broken',
          path: 'export.zip/activities/2.tcx',
          format: 'TCX',
        },
      ],
    };
    const files = () => [
      { path: 'export.zip/activities/1.tcx', bytes: tcx },
      { path: 'export.zip/activities/2.tcx', bytes: Buffer.from('<nope/>') },
      { path: 'export.zip/profile.csv', bytes: Buffer.from('a,b') },
    ];
    const target = await newImport({
      source: MigrationSource.STRAVA,
      user,
      athleteId,
    });

    const preview = await importer.preview(target, activities);
    expect(preview.activities).toEqual({ new: 2, existing: 0 });

    const report = await importer.import(target, activities, files());
    expect(report.created.activities).toBe(1);
    expect(report.failed).toEqual([
      expect.objectContaining({
        kind: 'ACTIVITY',
        externalId: 'export.zip/activities/2.tcx',
        reason: 'TCX_INVALID',
      }),
    ]);
    const event = await prisma.event.findFirstOrThrow({
      where: { athleteId, type: 'ACTIVITY' },
      include: { activity: true },
    });
    expect(event.name).toBe('Morning run');
    expect(event.activity?.description).toBe('Easy');
    expect(event.activity?.provider).toBeNull();

    // The same archive again: nothing twice
    const again = await newImport({
      source: MigrationSource.STRAVA,
      user,
      athleteId,
    });
    expect((await importer.preview(again, activities)).activities).toEqual({
      new: 1,
      existing: 1,
    });
    const second = await importer.import(again, activities, files());
    expect(second.created.activities).toBe(0);
    expect(second.skipped.activities).toBe(1);

    // Another platform's copy of the same file, unnamed: recognised too
    const garmin = await newImport({
      source: MigrationSource.GARMIN,
      user,
      athleteId,
    });
    // Told before the import: the calendar already holds it
    expect(
      (
        await importer.preview(
          garmin,
          { ...emptyBundle(), activities: [activities.activities[0]] },
          files(),
        )
      ).activities,
    ).toEqual({ new: 0, existing: 1 });
    const third = await importer.import(
      garmin,
      { ...emptyBundle(), activities: [activities.activities[0]] },
      files(),
    );
    expect(third.skipped.activities).toBe(1);

    expect(await importer.undo(target.migrationImportId)).toBe(1);
    expect(await prisma.event.count({ where: { athleteId } })).toBe(0);
    expect(await prisma.eventActivity.count()).toBe(0);
  });
});
