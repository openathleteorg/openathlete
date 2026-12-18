import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { hrMaxSuggestion } from './hr-max-suggestion';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const DAY = 24 * 3_600_000;
const NOW = new Date('2026-12-16T18:00:00Z');

describe('hrMaxSuggestion (PostgreSQL)', () => {
  let prisma: PrismaService;
  let athleteId: number;
  let seq = 0;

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
    const user = await prisma.user.create({
      data: {
        email: 'runner@example.com',
        password: 'x',
        firstName: 'Ana',
        lastName: 'Lopez',
        athlete: { create: {} },
      },
      include: { athlete: true },
    });
    athleteId = user.athlete!.athleteId;
  });

  /** A session and the highest heart rate it held for a minute, and for 5 s */
  const session = async (daysAgo: number, minute: number, spike = minute) => {
    const startDate = new Date(NOW.getTime() - daysAgo * DAY);
    const event = await prisma.event.create({
      data: {
        name: 'Session',
        type: 'ACTIVITY',
        startDate,
        endDate: startDate,
        athleteId,
        activity: {
          create: {
            distance: 10_000,
            elevationGain: 0,
            movingTime: 3600,
            averageSpeed: 3,
            maxSpeed: 4,
            externalId: `activity-${++seq}`,
            sport: 'RUNNING',
            provider: 'STRAVA',
          },
        },
      },
      select: { activity: { select: { eventActivityId: true } } },
    });
    const eventActivityId = event.activity!.eventActivityId;
    await prisma.record.createMany({
      data: [
        { duration: 60, value: minute },
        { duration: 5, value: spike },
      ].map((effort) => ({
        ...effort,
        athleteId,
        eventActivityId,
        date: startDate,
        type: 'HEARTRATE' as const,
      })),
    });
    return eventActivityId;
  };

  it('reads the highest confirmed minute, not the spikes', async () => {
    for (const minute of [150, 160, 170, 186, 187]) {
      await session(10, minute, 215);
    }
    expect(await hrMaxSuggestion(prisma, athleteId, NOW)).toEqual({
      hrMax: 187,
      sessions: 5,
    });
  });

  it('leaves out old sessions and the efforts set aside', async () => {
    for (const minute of [150, 160, 170, 180, 181]) await session(10, minute);
    // Three years ago, and higher
    await session(1100, 195);
    await session(1101, 196);
    // A faulty strap, set aside by the athlete
    for (const minute of [204, 205]) {
      const eventActivityId = await session(5, minute);
      await prisma.recordExclusion.create({
        data: { eventActivityId, type: 'HEARTRATE' },
      });
    }
    expect(await hrMaxSuggestion(prisma, athleteId, NOW)).toEqual({
      hrMax: 181,
      sessions: 5,
    });
  });

  it('proposes nothing from a few sessions', async () => {
    await session(3, 186);
    await session(4, 187);
    expect(await hrMaxSuggestion(prisma, athleteId, NOW)).toEqual({
      hrMax: null,
      sessions: 2,
    });
  });
});
