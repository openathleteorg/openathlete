import { Prisma } from '@openathlete/database';

import { CaslAbilityFactory } from 'src/modules/auth';
import {
  DELETED_ATHLETE_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  activityDayStart,
  addUtcDays,
  calculateTrimpFromAverage,
} from '../helpers/training-load';
import { TrainingLoadService } from './training-load.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

// The fixture's run (activity 3501 of event 3002) has a TRIMP entry of 80
const ACTIVITY_ID = 3501;

describe('recalculating TRIMP after the heart rate profile changes (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: TrainingLoadService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new TrainingLoadService(prisma, new CaslAbilityFactory());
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
      data: { averageHeartrate: 150 },
    });
  });

  const trimpOfTheRun = async () =>
    (
      await prisma.trainingLoadEntry.findFirstOrThrow({
        where: {
          activityId: ACTIVITY_ID,
          calculation: { athleteId: DELETED_ATHLETE_ID, type: 'TRIMP' },
        },
      })
    ).value;

  const logHeartRate = (type: 'HR_MAX' | 'HR_REST', value: number) =>
    prisma.athleteMetric.create({
      data: {
        athleteId: DELETED_ATHLETE_ID,
        type,
        value,
        date: new Date('2026-11-14T00:00:00Z'),
      },
    });

  it('keeps the loads while HR max or resting HR is missing', async () => {
    await logHeartRate('HR_MAX', 183);
    expect(await service.recalculateAthleteTrimp(DELETED_ATHLETE_ID)).toEqual({
      processed: 0,
      errors: 0,
      skipped: 'no HR max or resting HR',
    });
    expect(await trimpOfTheRun()).toBe(80);
  });

  it('computes every activity again with the new values', async () => {
    await logHeartRate('HR_MAX', 183);
    await logHeartRate('HR_REST', 50);
    expect(await service.recalculateAthleteTrimp(DELETED_ATHLETE_ID)).toEqual({
      processed: 1,
      errors: 0,
      planned: 0,
    });
    const first = await trimpOfTheRun();
    expect(first).not.toBe(80);
    expect(first).toBeGreaterThan(0);

    // A lower HR max makes the same run harder
    await prisma.athleteMetric.updateMany({
      where: { athleteId: DELETED_ATHLETE_ID, type: 'HR_MAX' },
      data: { value: 170 },
    });
    await service.recalculateAthleteTrimp(DELETED_ATHLETE_ID);
    expect(await trimpOfTheRun()).toBeGreaterThan(first);
    // Overwritten, not added
    expect(
      await prisma.trainingLoadEntry.count({
        where: { activityId: ACTIVITY_ID, calculation: { type: 'TRIMP' } },
      }),
    ).toBe(1);
  });

  it('skips activities recorded without heart rate', async () => {
    await prisma.eventActivity.update({
      where: { eventActivityId: ACTIVITY_ID },
      data: { averageHeartrate: 0 },
    });
    await logHeartRate('HR_MAX', 183);
    await logHeartRate('HR_REST', 50);
    expect(await service.recalculateAthleteTrimp(DELETED_ATHLETE_ID)).toEqual({
      processed: 0,
      errors: 0,
      planned: 0,
    });
    expect(await trimpOfTheRun()).toBe(80);
  });

  it('creates an athlete calculation once when two activities race for it', async () => {
    await prisma.trainingLoadCalculation.deleteMany({
      where: { athleteId: DELETED_ATHLETE_ID, type: 'FOSTER_RPE' },
    });
    // Two activities of a history import processed at the same time
    const [first, second] = await Promise.all([
      service['getOrCreateCalculation'](DELETED_ATHLETE_ID, 'FOSTER_RPE'),
      service['getOrCreateCalculation'](DELETED_ATHLETE_ID, 'FOSTER_RPE'),
    ]);
    expect(second.trainingLoadCalculationId).toBe(
      first.trainingLoadCalculationId,
    );
  });

  describe('planned sessions', () => {
    const today = activityDayStart(new Date());
    /** 10' at a target: a pace the athlete's VMA reads, or a power */
    const tenMinutesAt = (
      target: Prisma.WorkoutStepTargetCreateWithoutStepInput,
    ): Prisma.WorkoutStepCreateWithoutWorkoutInput => ({
      orderIndex: 0,
      stepType: 'STEADY',
      durationType: 'TIME',
      durationValue: 600,
      targets: { create: [target] },
    });
    const paceStep = tenMinutesAt({
      targetType: 'PACE',
      targetValue: 1000 / 270,
    });
    const powerStep = tenMinutesAt({ targetType: 'POWER', targetValue: 300 });
    const plan = async (
      days: number,
      step: Prisma.WorkoutStepCreateWithoutWorkoutInput,
      extra: { doneAt?: Date } = {},
    ) => {
      const startDate = addUtcDays(today, days);
      const event = await prisma.event.create({
        data: {
          athleteId: DELETED_ATHLETE_ID,
          type: 'TRAINING',
          name: 'Planned',
          startDate,
          endDate: startDate,
          training: {
            create: {
              sport: 'RUNNING',
              // What the AI estimated when the pace could not be read
              estimatedLoad: 42,
              ...extra,
              workout: { create: { steps: { create: [step] } } },
            },
          },
        },
        select: { eventId: true },
      });
      return event.eventId;
    };
    const loadOf = async (eventId: number) =>
      (
        await prisma.eventTraining.findUniqueOrThrow({
          where: { eventId },
        })
      ).estimatedLoad;

    it('estimates again the sessions still to do that it can read', async () => {
      const upcoming = await plan(3, paceStep);
      const todays = await plan(0, paceStep);
      const past = await plan(-3, paceStep);
      const done = await plan(3, paceStep, { doneAt: new Date() });
      const unreadable = await plan(3, powerStep);
      await logHeartRate('HR_MAX', 190);
      await logHeartRate('HR_REST', 50);
      await prisma.athleteMetric.create({
        data: {
          athleteId: DELETED_ATHLETE_ID,
          type: 'VMA',
          value: 20,
          date: new Date('2026-11-14T00:00:00Z'),
        },
      });

      expect(
        await service.recalculateAthleteTrimp(DELETED_ATHLETE_ID, {
          plannedOnly: true,
        }),
      ).toEqual({ processed: 0, errors: 0, planned: 2 });

      const expected = calculateTrimpFromAverage(
        50 + (1000 / 270 / (20 / 3.6)) * 140,
        600,
        190,
        50,
      ).value;
      expect(await loadOf(upcoming)).toBeCloseTo(expected, 6);
      expect(await loadOf(todays)).toBeCloseTo(expected, 6);
      // The past keeps the load it was planned with, done sessions too, and
      // a session the estimator cannot read keeps the AI's
      expect(await loadOf(past)).toBe(42);
      expect(await loadOf(done)).toBe(42);
      expect(await loadOf(unreadable)).toBe(42);
      // The activities were left alone
      expect(await trimpOfTheRun()).toBe(80);
    });

    it('keeps planned loads while HR max or resting HR is missing', async () => {
      const upcoming = await plan(3, paceStep);
      await logHeartRate('HR_MAX', 190);
      expect(
        await service.recalculateAthleteTrimp(DELETED_ATHLETE_ID, {
          plannedOnly: true,
        }),
      ).toMatchObject({ skipped: 'no HR max or resting HR' });
      expect(await loadOf(upcoming)).toBe(42);
    });
  });
});
