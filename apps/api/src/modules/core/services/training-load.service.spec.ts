import { NotFoundException } from '@nestjs/common';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { estimatePlannedSessionTrimp } from '../helpers/training-load';
import { TrainingLoadService } from './training-load.service';

const athlete: AuthUser = {
  userId: 2,
  email: 'athlete@example.test',
  athlete: { athleteId: 12 },
  coachAthletes: [],
};
const coach: AuthUser = {
  userId: 1,
  email: 'coach@example.test',
  athlete: null,
  coachAthletes: [{ athleteId: 12 }],
};
const stranger: AuthUser = {
  userId: 3,
  email: 'stranger@example.test',
  athlete: { athleteId: 99 },
  coachAthletes: [{ athleteId: 13 }],
};

function setup() {
  const activity = {
    eventId: 50,
    athleteId: 12,
    type: 'ACTIVITY',
    activity: { eventActivityId: 101 },
  };
  const entries = [{ value: 48.6, calculation: { type: 'TRIMP' } }];
  // Stand-in for the database: the stored activity matches when the query
  // names it and, if the query restricts athletes, allows its athlete.
  const findFirst = jest.fn(async ({ where }: { where: unknown }) => {
    const query = JSON.stringify(where);
    const athletes = [...query.matchAll(/"athleteId":(\d+)/g)].map(([, id]) =>
      Number(id),
    );
    return query.includes('"eventId":50') &&
      (!athletes.length || athletes.includes(activity.athleteId))
      ? activity
      : null;
  });
  const prisma = {
    event: { findFirst },
    trainingLoadEntry: { findMany: jest.fn().mockResolvedValue(entries) },
  };
  const service = new TrainingLoadService(
    prisma as unknown as PrismaService,
    new CaslAbilityFactory(),
  );
  return { prisma, service, entries };
}

describe('TrainingLoadService.getActivityTrainingLoads', () => {
  it.each([
    ['the athlete', athlete],
    ['a linked coach', coach],
  ])('returns the saved loads to %s', async (_who, user) => {
    const { prisma, service, entries } = setup();
    await expect(service.getActivityTrainingLoads(user, 50)).resolves.toBe(
      entries,
    );
    expect(prisma.trainingLoadEntry.findMany).toHaveBeenCalledWith({
      where: { activityId: 101 },
      include: { calculation: true },
    });
  });

  it('hides activities of athletes the user is not linked to', async () => {
    const { prisma, service } = setup();
    await expect(
      service.getActivityTrainingLoads(stranger, 50),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.trainingLoadEntry.findMany).not.toHaveBeenCalled();
  });
});

/**
 * Stand-in database for the weekly summary: TRIMP entries keyed by day, the
 * planned events of the range and the athlete's heart rate profile.
 */
function weeklySummaryService({
  loads = {},
  plannedEvents = [],
  heartRate = { HR_MAX: 190, HR_REST: 50 },
  firstActivity = Object.keys(loads).sort()[0],
}: {
  loads?: Record<string, number>;
  plannedEvents?: unknown[];
  heartRate?: Record<string, number>;
  /** Day of the athlete's first activity; by default their first load */
  firstActivity?: string;
}) {
  const prisma = {
    athlete: {
      findFirst: jest.fn().mockResolvedValue({ athleteId: 12 }),
      findUnique: jest.fn().mockResolvedValue({ user: { gender: 'MALE' } }),
    },
    athleteMetric: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(async ({ where }: { where: { type: string } }) =>
        where.type in heartRate ? { value: heartRate[where.type] } : null,
      ),
    },
    trainingLoadEntry: {
      findMany: jest.fn().mockResolvedValue(
        Object.entries(loads).map(([day, value]) => ({
          date: new Date(`${day}T00:00:00Z`),
          value,
        })),
      ),
    },
    event: {
      findMany: jest.fn().mockResolvedValue(plannedEvents),
      findFirst: jest
        .fn()
        .mockResolvedValue(
          firstActivity
            ? { startDate: new Date(`${firstActivity}T08:00:00Z`) }
            : null,
        ),
    },
  };
  const service = new TrainingLoadService(
    prisma as unknown as PrismaService,
    {
      getFor: jest.fn().mockResolvedValue({ can: () => true }),
    } as unknown as CaslAbilityFactory,
  );
  return { prisma, service };
}

describe('TrainingLoadService fitness', () => {
  // Three months of steady load, then the same days read through each method
  const loads = Object.fromEntries(
    Array.from({ length: 90 }, (_, index) => {
      const day = new Date(Date.UTC(2026, 3, 1 + index));
      return [day.toISOString().slice(0, 10), 60];
    }),
  );
  const day = new Date('2026-06-28T00:00:00Z');

  async function dailyCtl(from: string) {
    const { service } = weeklySummaryService({ loads });
    const days = await service.getDailyForm(
      athlete,
      new Date(from),
      day,
      12,
      false,
    );
    return days.at(-1)!.ctl;
  }

  it('returns the same daily and weekly data with one shared history read', async () => {
    const { service, prisma } = weeklySummaryService({ loads });
    const start = new Date('2026-06-22T00:00:00Z');
    const daily = await service.getDailyForm(athlete, start, day, 12, false);
    const weekly = await service.getWeeklyTrimpSummary(athlete, start, day, 12);
    expect(prisma.trainingLoadEntry.findMany).toHaveBeenCalledTimes(2);
    expect(prisma.event.findMany).toHaveBeenCalledTimes(2);
    expect(prisma.athleteMetric.findFirst).toHaveBeenCalledTimes(10);
    jest.clearAllMocks();
    expect(
      await service.getCalendarLoadSummary(athlete, start, day, 12, false),
    ).toEqual({ daily, weekly });
    expect(prisma.trainingLoadEntry.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.event.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.athleteMetric.findFirst).toHaveBeenCalledTimes(5);
    expect(prisma.event.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.athlete.findFirst).toHaveBeenCalledTimes(1);
  });

  it('includes wellness once and preserves a partial week range', async () => {
    const { service, prisma } = weeklySummaryService({ loads });
    const start = new Date('2026-06-23T00:00:00Z');
    const end = new Date('2026-06-25T00:00:00Z');
    prisma.athleteMetric.findMany.mockResolvedValue([
      { type: 'SLEEP_DURATION', value: 7.5, date: start },
    ]);
    const daily = await service.getDailyForm(athlete, start, end, 12, true);
    const weekly = await service.getWeeklyTrimpSummary(athlete, start, end, 12);
    jest.clearAllMocks();
    const result = await service.getCalendarLoadSummary(
      athlete,
      start,
      end,
      12,
      true,
    );
    expect(result).toEqual({ daily, weekly });
    expect(result.daily).toHaveLength(3);
    expect(result.daily[0].wellness).toEqual({ SLEEP_DURATION: 7.5 });
    expect(prisma.athleteMetric.findMany).toHaveBeenCalledTimes(1);
  });

  it('gives a date the same fitness whatever the period read', async () => {
    expect(await dailyCtl('2026-06-22T00:00:00Z')).toBe(
      await dailyCtl('2026-04-06T00:00:00Z'),
    );
  });

  it('agrees between the day by day form and the weekly summary', async () => {
    const { service } = weeklySummaryService({ loads });
    const weeks = await service.getWeeklyTrimpSummary(
      athlete,
      new Date('2026-06-22T00:00:00Z'),
      day,
      12,
    );
    const week = weeks.find(
      ({ weekStart }) => weekStart.toISOString().slice(0, 10) === '2026-06-22',
    );
    expect(week?.ctl).toBe(await dailyCtl('2026-06-22T00:00:00Z'));
  });
});

describe('TrainingLoadService weekly planned load', () => {
  beforeAll(() => {
    jest.useFakeTimers({ now: new Date('2026-10-14T10:00:00Z') });
  });
  afterAll(() => {
    jest.useRealTimers();
  });

  const session = (
    day: string,
    fields: {
      goalDuration?: number | null;
      goalRpe?: number | null;
      estimatedLoad?: number | null;
      relatedActivityId?: number | null;
    },
    type: 'training' | 'competition' = 'training',
  ) => {
    const goals = {
      goalDuration: fields.goalDuration ?? null,
      goalRpe: fields.goalRpe ?? null,
      relatedActivityId: fields.relatedActivityId ?? null,
    };
    return {
      startDate: new Date(`${day}T07:00:00Z`),
      training:
        type === 'training'
          ? { ...goals, estimatedLoad: fields.estimatedLoad ?? null }
          : null,
      competition: type === 'competition' ? goals : null,
    };
  };

  async function week(
    plannedEvents: unknown[],
    heartRate?: Record<string, number>,
  ) {
    const { service, prisma } = weeklySummaryService({
      plannedEvents,
      heartRate,
    });
    const summaries = await service.getWeeklyTrimpSummary(
      athlete,
      new Date('2026-10-19T00:00:00Z'),
      new Date('2026-10-19T00:00:00Z'),
    );
    return { summary: summaries[0], prisma };
  }

  it('estimates sessions and races without any AI estimate', async () => {
    const { summary, prisma } = await week([
      session('2026-10-20', { goalDuration: 3600, goalRpe: 0.5 }),
      session(
        '2026-10-25',
        { goalDuration: 5400, goalRpe: 0.9 },
        'competition',
      ),
    ]);

    // RPE 5/10 for an hour: about 73 TRIMP; the race adds far more
    expect(summary.estimatedLoad).toBeGreaterThan(73 + 150);
    expect(summary.plannedLoad).toBe(summary.estimatedLoad);
    expect(summary.totalLoad).toBe(summary.estimatedLoad);
    // Trainings and races of the range, in one query
    expect(prisma.event.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.event.findMany.mock.calls[0][0].where).toMatchObject({
      athleteId: 12,
      type: { in: ['TRAINING', 'COMPETITION'] },
    });
  });

  it('prefers the AI estimate, and leaves done sessions to the actual load', async () => {
    const { summary } = await week([
      session('2026-10-20', { goalDuration: 3600, estimatedLoad: 120 }),
      session('2026-10-21', {
        goalDuration: 3600,
        estimatedLoad: 80,
        relatedActivityId: 7,
      }),
    ]);
    expect(summary.estimatedLoad).toBe(120);
    expect(summary.plannedLoad).toBe(200);
  });

  it('projects the form at the end of the week', async () => {
    const { summary } = await week([
      session('2026-10-20', { goalDuration: 7200, goalRpe: 0.7 }),
    ]);
    expect(summary.formProjected).toBe(true);
    expect(summary.ctl).toBeGreaterThan(0);
    // A hard session on a blank history: fatigue outweighs fitness
    expect(summary.tsb).toBeLessThan(0);
  });

  it('cannot estimate without a heart rate profile, as for activities', async () => {
    const { summary } = await week(
      [session('2026-10-20', { goalDuration: 3600, goalRpe: 0.5 })],
      {},
    );
    expect(summary.estimatedLoad).toBe(0);
  });
});

describe('TrainingLoadService training load metrics in the athlete time zone', () => {
  // 22:00 UTC on the 7th is 01:30 the next day in Kolkata: the rider's local
  // today is already the 8th there
  beforeAll(() => {
    jest.useFakeTimers({ now: new Date('2026-12-07T22:00:00Z') });
  });
  afterAll(() => {
    jest.useRealTimers();
  });

  /** Stand-in database: one TRIMP entry on the athlete's local today */
  function metricsService(timeZone: string | null) {
    const entries = [{ date: new Date('2026-12-08T00:00:00Z'), value: 60 }];
    const prisma = {
      athlete: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ athleteId: 12, user: { timeZone } }),
        findUnique: jest.fn().mockResolvedValue({ athleteId: 12 }),
      },
      trainingLoadCalculation: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ trainingLoadCalculationId: 1 }),
      },
      trainingLoadEntry: {
        // The real read is bounded by date; the stand-in obeys, so a day
        // past the target never leaks into the metrics
        findMany: jest.fn(
          async ({ where }: { where: { date: { gte: Date; lte: Date } } }) =>
            entries.filter(
              (entry) =>
                entry.date >= where.date.gte && entry.date <= where.date.lte,
            ),
        ),
      },
      event: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new TrainingLoadService(
      prisma as unknown as PrismaService,
      {
        getFor: jest.fn().mockResolvedValue({ can: () => true }),
      } as unknown as CaslAbilityFactory,
    );
    return { prisma, service };
  }

  it('ends todays read on the local day, east of UTC', async () => {
    const { service } = metricsService('Asia/Kolkata');
    const metrics = await service.getTrainingLoadMetrics(athlete, 'TRIMP');
    // The entry of the 8th belongs to today in Kolkata and feeds the form,
    // where the UTC convention would leave it outside the read
    expect(metrics.totalLoad).toBe(60);
    expect(metrics.ctl).toBeGreaterThan(0);
  });

  it('reads the UTC day when the athlete has no time zone', async () => {
    const { service } = metricsService(null);
    const metrics = await service.getTrainingLoadMetrics(athlete, 'TRIMP');
    // The same entry falls on the day after the UTC today: missed
    expect(metrics.totalLoad).toBe(0);
    expect(metrics.ctl).toBe(0);
  });
});

describe('TrainingLoadService planned loads recalculation', () => {
  /** An athlete with HR max, resting HR and VMA, and one session to do */
  function recalcService(timeZone: string | null) {
    const training = {
      eventTrainingId: 70,
      sport: 'RUNNING',
      goalDuration: null,
      goalRpe: null,
      estimatedLoad: 42,
      workout: {
        steps: [
          {
            durationType: 'TIME',
            durationValue: 600,
            targets: [{ targetType: 'PACE', targetValue: 1000 / 270 }],
          },
        ],
      },
    };
    const metrics: Record<string, number> = {
      HR_MAX: 190,
      HR_REST: 50,
      VMA: 20,
    };
    const prisma = {
      athlete: {
        findUnique: jest.fn().mockResolvedValue({
          userId: 2,
          user: { gender: 'MALE', timeZone },
          trainingZones: [],
        }),
      },
      athleteMetric: {
        findFirst: jest.fn(async ({ where }: { where: { type: string } }) =>
          where.type in metrics ? { value: metrics[where.type] } : null,
        ),
      },
      event: { findMany: jest.fn().mockResolvedValue([{ training }]) },
      eventTraining: { update: jest.fn() },
    };
    const service = new TrainingLoadService(
      prisma as unknown as PrismaService,
      new CaslAbilityFactory(),
    );
    return { prisma, service };
  }

  afterEach(() => jest.useRealTimers());

  it.each([
    // 23:30 on the 11th in New York: its midnight was 05:00 UTC
    ['America/New_York', '2026-12-12T04:30:00Z', '2026-12-11T05:00:00Z'],
    // 08:00 on the 12th in Auckland: its midnight was 11:00 UTC on the 11th
    ['Pacific/Auckland', '2026-12-11T19:00:00Z', '2026-12-11T11:00:00Z'],
    [null, '2026-12-11T19:00:00Z', '2026-12-11T00:00:00Z'],
  ])(
    'starts from the local midnight of an athlete in %s',
    async (timeZone, now, midnight) => {
      jest.useFakeTimers({ now: new Date(now), doNotFake: ['nextTick'] });
      const { prisma, service } = recalcService(timeZone);
      await expect(
        service.recalculateAthleteTrimp(12, { plannedOnly: true }),
      ).resolves.toEqual({ processed: 0, errors: 0, planned: 1 });
      expect(prisma.event.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.event.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            type: 'TRAINING',
            startDate: { gte: new Date(midnight) },
            training: { doneAt: null, relatedActivityId: null },
          }),
        }),
      );
      expect(prisma.eventTraining.update).toHaveBeenCalledWith({
        where: { eventTrainingId: 70 },
        data: { estimatedLoad: expect.any(Number) },
      });
    },
  );

  it('leaves a load that has not changed', async () => {
    const { prisma, service } = recalcService(null);
    const [{ training }] = await prisma.event.findMany();
    const { value } = estimatePlannedSessionTrimp({
      sport: 'RUNNING',
      workout: training.workout,
      profile: { hrMax: 190, hrRest: 50, vma: 20, gender: 'male' },
    })!;
    training.estimatedLoad = value;
    await expect(
      service.recalculateAthleteTrimp(12, { plannedOnly: true }),
    ).resolves.toEqual({ processed: 0, errors: 0, planned: 0 });
    expect(prisma.eventTraining.update).not.toHaveBeenCalled();
  });
});
