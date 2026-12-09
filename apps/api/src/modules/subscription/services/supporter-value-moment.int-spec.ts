import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { valueMomentsReachedAt } from './supporter-value-moment';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );
}

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2027-02-10T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe('Moments of value (PostgreSQL)', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE "user", athlete, event, provider_account, provider_workout_export RESTART IDENTITY CASCADE',
    );
  });

  const createUser = async (createdAt: Date) => {
    const user = await prisma.user.create({
      data: {
        email: 'moment@example.com',
        password: 'x',
        firstName: 'A',
        lastName: 'B',
        createdAt,
        athlete: { create: {} },
      },
      select: { userId: true, athlete: { select: { athleteId: true } } },
    });
    return { userId: user.userId, athleteId: user.athlete!.athleteId };
  };

  const addActivity = (athleteId: number, startDate: Date) =>
    prisma.event.create({
      data: {
        name: 'Run',
        type: 'ACTIVITY',
        startDate,
        endDate: new Date(startDate.getTime() + 3_600_000),
        athleteId,
      },
    });

  /** A planned session with a workout, sent to the given watches */
  const sendSession = async (
    athleteId: number,
    sentAt: Date,
    providers: ('GARMIN' | 'COROS')[] = ['GARMIN'],
    status: 'success' | 'failed' = 'success',
  ) => {
    const event = await prisma.event.create({
      data: {
        name: 'Intervals',
        type: 'TRAINING',
        startDate: sentAt,
        endDate: sentAt,
        athleteId,
        training: {
          create: { sport: 'RUNNING', workout: { create: {} } },
        },
      },
      select: { training: { select: { workout: true } } },
    });
    for (const provider of providers) {
      await prisma.providerWorkoutExport.create({
        data: {
          athleteId,
          provider,
          workoutId: event.training!.workout!.workoutId,
          plannedDate: sentAt,
          contentHash: 'h',
          status,
          createdAt: sentAt,
        },
      });
    }
  };

  it('finds nothing for a new account', async () => {
    const { userId } = await createUser(ago(2 * DAY));
    await expect(
      valueMomentsReachedAt(prisma, userId, ago(2 * DAY), NOW),
    ).resolves.toEqual({
      import_done: null,
      watch_sessions_10: null,
      active_30d: null,
    });
  });

  it('dates the import from the provider, or a day after connecting', async () => {
    const { userId, athleteId } = await createUser(ago(5 * DAY));
    await prisma.providerAccount.create({
      data: {
        athleteId,
        provider: 'STRAVA',
        accessToken: 'x',
        createdAt: ago(4 * DAY),
      },
    });
    // Connected, but no activity came in: nothing to celebrate
    expect(
      (await valueMomentsReachedAt(prisma, userId, ago(5 * DAY), NOW))
        .import_done,
    ).toBeNull();

    await addActivity(athleteId, new Date('2025-06-01T07:00:00Z'));
    expect(
      (await valueMomentsReachedAt(prisma, userId, ago(5 * DAY), NOW))
        .import_done,
    ).toEqual(ago(3 * DAY));

    await prisma.providerAccount.create({
      data: {
        athleteId,
        provider: 'GARMIN',
        accessToken: 'x',
        createdAt: ago(4 * DAY),
        fullImportCompletedAt: ago(4 * DAY - 3_600_000),
      },
    });
    expect(
      (await valueMomentsReachedAt(prisma, userId, ago(5 * DAY), NOW))
        .import_done,
    ).toEqual(ago(4 * DAY - 3_600_000));
  });

  it('dates the 10th session sent, counting a session once', async () => {
    const { userId, athleteId } = await createUser(ago(60 * DAY));
    // Sent to two watches: one session
    await sendSession(athleteId, ago(20 * DAY), ['GARMIN', 'COROS']);
    await sendSession(athleteId, ago(19 * DAY), ['GARMIN'], 'failed');
    for (let i = 0; i < 8; i++)
      await sendSession(athleteId, ago((18 - i) * DAY));
    expect(
      (await valueMomentsReachedAt(prisma, userId, ago(60 * DAY), NOW))
        .watch_sessions_10,
    ).toBeNull();

    await sendSession(athleteId, ago(5 * DAY));
    await sendSession(athleteId, ago(DAY));
    expect(
      (await valueMomentsReachedAt(prisma, userId, ago(60 * DAY), NOW))
        .watch_sessions_10,
    ).toEqual(ago(5 * DAY));
  });

  it('needs 8 UTC days with an activity in the first 30 days', async () => {
    const createdAt = ago(35 * DAY);
    const { userId, athleteId } = await createUser(createdAt);
    // Two activities the same UTC day count once; one before sign-up not at all
    await addActivity(athleteId, ago(40 * DAY));
    await addActivity(athleteId, new Date(ago(34 * DAY).setUTCHours(1)));
    await addActivity(athleteId, new Date(ago(34 * DAY).setUTCHours(22)));
    for (let i = 0; i < 6; i++)
      await addActivity(athleteId, ago((33 - i) * DAY));
    // After the first 30 days: too late for this moment
    await addActivity(athleteId, ago(2 * DAY));
    expect(
      (await valueMomentsReachedAt(prisma, userId, createdAt, NOW)).active_30d,
    ).toBeNull();

    await addActivity(athleteId, ago(10 * DAY));
    expect(
      (await valueMomentsReachedAt(prisma, userId, createdAt, NOW)).active_30d,
    ).toEqual(ago(5 * DAY));
  });
});
