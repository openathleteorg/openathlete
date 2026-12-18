import { gettingStartedStepDone } from '@openathlete/shared';

import {
  COACH_USER_ID,
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { CoachGettingStartedService } from './coach-getting-started.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const now = 'CURRENT_TIMESTAMP';

/** Sessions the given user planned for an athlete, one per date */
const planned = (athleteId: number, createdBy: number, dates: string[]) =>
  prisma.$executeRawUnsafe(
    `INSERT INTO event (start_date, end_date, name, type, athlete_id, created_by_id, updated_at) VALUES ${dates
      .map(
        (date) =>
          `('${date}', '${date}', 'Run', 'TRAINING', ${athleteId}, ${createdBy}, ${now})`,
      )
      .join(', ')}`,
  );

let prisma: PrismaService;

describe("coach's first steps (PostgreSQL)", () => {
  let service: CoachGettingStartedService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new CoachGettingStartedService(prisma);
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
  });

  it('counts each athlete once, invited or linked, and never the demo', async () => {
    // User 1001 coaches athlete 2002 and a demo athlete, and invited a friend
    // who has not signed up yet (status null)
    await prisma.$executeRawUnsafe(
      `INSERT INTO athlete_invitation (email, user_id, status, updated_at) VALUES
        ('COACH@example.com', ${DELETED_USER_ID}, 'ACCEPTED', ${now}),
        ('no@example.com', ${DELETED_USER_ID}, 'REJECTED', ${now})`,
    );
    const linkedEmail = await prisma.user.findUniqueOrThrow({
      where: { userId: COACH_USER_ID },
      select: { email: true },
    });
    expect(linkedEmail.email).toBe('coach@example.com');

    await expect(service.get(DELETED_USER_ID)).resolves.toEqual({
      invited: 2,
      linked: 1,
      workoutSent: false,
      weekPlanned: false,
      // The fixture holds a finished TrainingPeaks import of theirs
      libraryImported: true,
      skipped: [],
    });
  });

  it('counts a skipped step as done, once', async () => {
    await service.skip(COACH_USER_ID, 'workout');
    const steps = await service.skip(COACH_USER_ID, 'workout');
    expect(steps.workoutSent).toBe(false);
    expect(steps.skipped).toEqual(['workout']);
    expect(gettingStartedStepDone(steps, 'workout')).toBe(true);
    // Another coach's list is untouched
    expect((await service.get(DELETED_USER_ID)).skipped).toEqual([]);
  });

  it('sees a week planned once three sessions share a week', async () => {
    // Monday 5 and Sunday 11 January 2026 are one week, Monday 12 the next
    await planned(DELETED_ATHLETE_ID, COACH_USER_ID, [
      '2026-01-05',
      '2026-01-11',
      '2026-01-12',
    ]);
    // The athlete's own sessions are not the coach's planning
    await planned(DELETED_ATHLETE_ID, DELETED_USER_ID, ['2026-01-07']);
    expect((await service.get(COACH_USER_ID)).weekPlanned).toBe(false);

    await planned(DELETED_ATHLETE_ID, COACH_USER_ID, ['2026-01-08']);
    expect((await service.get(COACH_USER_ID)).weekPlanned).toBe(true);
  });

  it('counts a week planned on the demo athlete, where a coach first tries', async () => {
    await planned(2009, DELETED_USER_ID, [
      '2026-01-05',
      '2026-01-06',
      '2026-01-07',
    ]);
    expect((await service.get(DELETED_USER_ID)).weekPlanned).toBe(true);
  });

  it('ends the first step with one athlete who joined, or three invitations', () => {
    const steps = {
      invited: 2,
      linked: 0,
      workoutSent: false,
      weekPlanned: false,
      libraryImported: false,
      skipped: [],
    };
    expect(gettingStartedStepDone(steps, 'invites')).toBe(false);
    expect(gettingStartedStepDone({ ...steps, linked: 1 }, 'invites')).toBe(
      true,
    );
    expect(gettingStartedStepDone({ ...steps, invited: 3 }, 'invites')).toBe(
      true,
    );
  });

  it("sees a session of the coach's on a watch, and a finished import", async () => {
    // The fixture's session 3001 has a workout queued for Garmin
    await prisma.$executeRawUnsafe(
      `UPDATE event SET created_by_id = ${COACH_USER_ID} WHERE event_id = 3001`,
    );
    expect((await service.get(COACH_USER_ID)).workoutSent).toBe(false);
    await prisma.$executeRawUnsafe(
      `UPDATE provider_workout_export SET status = 'success'`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO migration_import (source, status, user_id, updated_at) VALUES ('TRAININGPEAKS', 'DONE', ${COACH_USER_ID}, ${now})`,
    );

    await expect(service.get(COACH_USER_ID)).resolves.toMatchObject({
      workoutSent: true,
      libraryImported: true,
    });
  });
});
