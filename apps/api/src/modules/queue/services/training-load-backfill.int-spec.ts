import { accountFixtureSql } from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  LOAD_BUCKETING_VERSION,
  TrainingLoadBackfillService,
} from './training-load-backfill.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

// The fixture's activity 3501, on event 3002 of athlete 2001 (user 1001)
const ACTIVITY_ID = 3501;
const EVENT_ID = 3002;
const USER_ID = 1001;

/** 23:30 in Montreal on January 5: January 6 in UTC, January 5 lived */
const EVENING_START = new Date('2026-01-06T04:30:00.000Z');
const UTC_DAY = new Date('2026-01-06T00:00:00.000Z');
const LOCAL_DAY = new Date('2026-01-05T00:00:00.000Z');

describe('training load backfill (PostgreSQL)', () => {
  let prisma: PrismaService;
  let backfill: TrainingLoadBackfillService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    backfill = new TrainingLoadBackfillService(prisma);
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
    await prisma.user.update({
      where: { userId: USER_ID },
      data: { timeZone: 'America/Montreal' },
    });
    await prisma.event.update({
      where: { eventId: EVENT_ID },
      data: { startDate: EVENING_START },
    });
    // TRUNCATE ... CASCADE over the whole schema plus the fixtures can exceed
    // the 5 s hook default when the machine is loaded
  }, 20000);

  it('re-buckets an evening ride onto the day the rider lived', async () => {
    // The fixture's entry, moved onto the UTC day the evening ride ended on
    await prisma.trainingLoadEntry.updateMany({
      where: { activityId: ACTIVITY_ID },
      data: { date: UTC_DAY, value: 50 },
    });

    expect(await backfill.run()).toBe(1);

    const entry = await prisma.trainingLoadEntry.findFirstOrThrow({
      where: { activityId: ACTIVITY_ID },
    });
    expect(entry.date).toEqual(LOCAL_DAY);
    expect(entry.value).toBe(50);
    const activity = await prisma.eventActivity.findUniqueOrThrow({
      where: { eventActivityId: ACTIVITY_ID },
    });
    expect(activity.loadBucketingVersion).toBe(LOAD_BUCKETING_VERSION);

    // A second run has nothing left to do
    expect(await backfill.run()).toBe(0);
  });

  it('leaves entries already on the local day alone', async () => {
    // The fixture's entry, already on the day the rider lived
    await prisma.trainingLoadEntry.updateMany({
      where: { activityId: ACTIVITY_ID },
      data: { date: LOCAL_DAY, value: 42 },
    });

    expect(await backfill.run()).toBe(1); // visited, date already right

    const entry = await prisma.trainingLoadEntry.findFirstOrThrow({
      where: { activityId: ACTIVITY_ID },
    });
    expect(entry.date).toEqual(LOCAL_DAY);
    expect(entry.value).toBe(42);
  });

  it('does not visit activities without load entries', async () => {
    // Without the fixture's entry, the activity has nothing to re-bucket
    await prisma.trainingLoadEntry.deleteMany({
      where: { activityId: ACTIVITY_ID },
    });

    expect(await backfill.run()).toBe(0);
    const activity = await prisma.eventActivity.findUniqueOrThrow({
      where: { eventActivityId: ACTIVITY_ID },
    });
    expect(activity.loadBucketingVersion).toBe(0);
  });
});
