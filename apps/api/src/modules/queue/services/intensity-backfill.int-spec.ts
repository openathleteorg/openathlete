import { ActivityStream } from '@openathlete/shared';

import { accountFixtureSql } from 'src/modules/auth/services/account-deletion.fixture';
import { compressActivityStream } from 'src/modules/core/helpers/activity-stream';
import {
  INTENSITY_VERSION,
  IntensityProcessor,
} from 'src/modules/core/services/pipeline/processors/intensity.processor';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { IntensityBackfillService } from './intensity-backfill.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

// The fixture's activity 3501, on event 3002 of athlete 2001
const ACTIVITY_ID = 3501;
const ATHLETE_ID = 2001;

/** Ten minutes at 120 bpm */
const stream = compressActivityStream({
  time: Array.from({ length: 601 }, (_, i) => i),
  heartrate: Array.from({ length: 601 }, () => 120),
} as ActivityStream);

describe('intensity backfill (PostgreSQL)', () => {
  let prisma: PrismaService;
  let backfill: IntensityBackfillService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    backfill = new IntensityBackfillService(
      prisma,
      new IntensityProcessor(prisma),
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
    await prisma.eventActivity.update({
      where: { eventActivityId: ACTIVITY_ID },
      data: { stream: stream as object },
    });
    await prisma.trainingZoneValue.deleteMany({
      where: { trainingZone: { athleteId: ATHLETE_ID } },
    });
    await prisma.trainingZone.deleteMany({ where: { athleteId: ATHLETE_ID } });
    // Created out of order: thresholds decide the domains, not creation
    for (const [index, min] of [170, 100, 140].entries()) {
      await prisma.trainingZone.create({
        data: {
          name: `Zone ${index}`,
          description: '',
          index,
          type: 'HEARTRATE',
          color: '#000000',
          athleteId: ATHLETE_ID,
          values: { create: [{ min, max: min + 29, sports: [] }] },
        },
      });
    }
  });

  it('sorts the recording in the athlete zones', async () => {
    expect(await backfill.run()).toBeGreaterThanOrEqual(1);
    const activity = await prisma.eventActivity.findUniqueOrThrow({
      where: { eventActivityId: ACTIVITY_ID },
    });
    expect(activity.intensitySeconds).toEqual([600, 0, 0]);
    expect(activity.intensityVersion).toBe(INTENSITY_VERSION);
  });

  it('keeps one profile when several refreshes of an activity overlap', async () => {
    // A run at a steady 3 m/s: speed bins, keyed by (activity, kind, bin)
    await prisma.eventActivity.update({
      where: { eventActivityId: ACTIVITY_ID },
      data: {
        stream: compressActivityStream({
          time: Array.from({ length: 601 }, (_, i) => i),
          heartrate: Array.from({ length: 601 }, () => 120),
          gap: Array.from({ length: 601 }, () => 3),
        } as ActivityStream) as object,
      },
    });
    const processor = new IntensityProcessor(prisma);
    const ctx = { eventActivityId: ACTIVITY_ID, eventId: 3002 };

    // The import pipeline and the backfill can pick the same activity at once
    await Promise.all(Array.from({ length: 5 }, () => processor.run(ctx)));

    const bins = await prisma.activityProfileBin.findMany({
      where: { eventActivityId: ACTIVITY_ID, kind: 'SPEED' },
    });
    expect(bins).toHaveLength(1);
    const activity = await prisma.eventActivity.findUniqueOrThrow({
      where: { eventActivityId: ACTIVITY_ID },
    });
    expect(activity.intensityVersion).toBe(INTENSITY_VERSION);
  });

  it('backfills an already processed virtual ride and does not repeat completed work', async () => {
    const count = 421;
    await prisma.eventActivity.update({
      where: { eventActivityId: ACTIVITY_ID },
      data: {
        sport: 'VIRTUAL_RIDE',
        intensityVersion: 5,
        stream: compressActivityStream({
          time: Array.from({ length: count }, (_, i) => i * 10),
          watts: Array(count).fill(200),
          heartrate: Array.from({ length: count }, (_, i) =>
            i < 210 ? 140 : 154,
          ),
        } as ActivityStream) as object,
      },
    });
    expect(await backfill.run()).toBeGreaterThanOrEqual(1);
    const bins = await prisma.activityProfileBin.findMany({
      where: { eventActivityId: ACTIVITY_ID },
    });
    expect(bins.map(({ kind }) => kind).sort()).toEqual([
      'DRIFT_HEARTRATE',
      'DRIFT_POWER',
      'POWER',
    ]);
    expect(bins.find(({ kind }) => kind === 'POWER')?.value).toBeGreaterThan(
      140,
    );
    const activity = await prisma.eventActivity.findUniqueOrThrow({
      where: { eventActivityId: ACTIVITY_ID },
    });
    expect(activity.sport).toBe('VIRTUAL_RIDE');
    expect(activity.intensityVersion).toBe(INTENSITY_VERSION);
    expect(await backfill.run()).toBe(0);
    expect(
      await prisma.activityProfileBin.count({
        where: { eventActivityId: ACTIVITY_ID },
      }),
    ).toBe(3);
  });

  it('backfills ground contact drift on a run of an older version', async () => {
    await prisma.eventActivity.update({
      where: { eventActivityId: ACTIVITY_ID },
      data: {
        sport: 'RUNNING',
        intensityVersion: 6,
        stream: compressActivityStream({
          time: [0, 300, 1200, 2400, 2700, 3600],
          stanceTime: [200, null, 200, 220, null, 220],
        }) as object,
      },
    });
    expect(await backfill.run()).toBeGreaterThanOrEqual(1);
    const bin = await prisma.activityProfileBin.findFirst({
      where: { eventActivityId: ACTIVITY_ID, kind: 'DRIFT_GROUND_CONTACT' },
    });
    expect(bin?.value).toBeCloseTo(10);
    expect(await backfill.run()).toBe(0);
  });

  it('does nothing once every activity is up to date', async () => {
    await backfill.run();
    expect(await backfill.run()).toBe(0);
  });

  it('reads the recording again once marked out of date', async () => {
    await backfill.run();
    await prisma.trainingZoneValue.updateMany({
      where: { min: 140, trainingZone: { athleteId: ATHLETE_ID } },
      data: { min: 110 },
    });
    await prisma.eventActivity.update({
      where: { eventActivityId: ACTIVITY_ID },
      data: { intensityVersion: 0 },
    });
    await backfill.run();
    const activity = await prisma.eventActivity.findUniqueOrThrow({
      where: { eventActivityId: ACTIVITY_ID },
    });
    expect(activity.intensitySeconds).toEqual([0, 600, 0]);
  });
});
