import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { Prisma } from '@openathlete/database';

import { accountFixtureSql } from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const migration = readFileSync(
  join(
    dirname(require.resolve('@openathlete/database/package.json')),
    'prisma/schema/migrations/20270101170000_garmin_run_cadence_one_foot/migration.sql',
  ),
  'utf8',
);

describe('garmin_run_cadence_one_foot migration (PostgreSQL)', () => {
  let prisma: PrismaService;
  let athleteId: number;
  let count = 0;

  const addActivity = async (
    data: Partial<Prisma.EventActivityUncheckedCreateInput>,
  ) => {
    const startDate = new Date('2026-12-30T12:00:00Z');
    const event = await prisma.event.create({
      data: {
        athleteId,
        name: 'Activity',
        type: 'ACTIVITY',
        startDate,
        endDate: new Date(startDate.getTime() + 1_200_000),
      },
    });
    const activity = await prisma.eventActivity.create({
      data: {
        eventId: event.eventId,
        provider: 'GARMIN',
        externalId: `cadence-${++count}`,
        sport: 'RUNNING',
        distance: 3600,
        elevationGain: 0,
        movingTime: 1200,
        averageSpeed: 3,
        maxSpeed: 3,
        averageCadence: 160,
        ...data,
      },
    });
    return activity.eventActivityId;
  };

  const cadenceOf = async (eventActivityId: number) => {
    const row = await prisma.eventActivity.findUniqueOrThrow({
      where: { eventActivityId },
      select: { averageCadence: true, originalSummary: true },
    });
    return [row.averageCadence, row.originalSummary];
  };

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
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
    ({ athleteId } = await prisma.athlete.findFirstOrThrow());
    // The fixture brings its own activities
    await prisma.$executeRaw`UPDATE "event_activity" SET "average_cadence" = NULL, "original_summary" = NULL`;
  });

  it('halves the cadence of Garmin activities on foot', async () => {
    const run = await addActivity({});
    const decimal = await addActivity({ averageCadence: 150.5 });
    const walk = await addActivity({ sport: 'WALK', averageCadence: 110 });

    expect(await prisma.$executeRawUnsafe(migration)).toBe(3);

    expect(await cadenceOf(run)).toEqual([80, null]);
    expect(await cadenceOf(decimal)).toEqual([75.3, null]);
    expect(await cadenceOf(walk)).toEqual([55, null]);
  });

  it('leaves rides, other sources and the personal Garmin import', async () => {
    const others = [
      await addActivity({ sport: 'CYCLING', averageCadence: 88 }),
      await addActivity({ provider: null, averageCadence: 80 }),
      await addActivity({ provider: 'STRAVA', averageCadence: 80 }),
      await addActivity({
        externalId: 'garmin-personal:1:123',
        averageCadence: 80,
      }),
      await addActivity({ averageCadence: null }),
    ];
    const before = await Promise.all(others.map(cadenceOf));

    expect(await prisma.$executeRawUnsafe(migration)).toBe(0);

    expect(await Promise.all(others.map(cadenceOf))).toEqual(before);
  });

  it('halves the recorded cadence of a corrected run, not one computed again', async () => {
    const originalSummary = { distance: 3600, averageCadence: 160 };
    const kept = await addActivity({ originalSummary });
    const computed = await addActivity({ originalSummary, averageCadence: 79 });
    const halved = { distance: 3600, averageCadence: 80 };

    await prisma.$executeRawUnsafe(migration);

    expect(await cadenceOf(kept)).toEqual([80, halved]);
    expect(await cadenceOf(computed)).toEqual([79, halved]);
  });
});
