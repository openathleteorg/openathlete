import { ForbiddenException } from '@nestjs/common';

import { SPORT_TYPE, statisticsDurabilitySchema } from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { StatisticsService } from './statistics.service';
import { TrainingLoadService } from './training-load.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

describe('StatisticsService (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: StatisticsService;
  const athlete = {
    userId: DELETED_USER_ID,
    email: 'athlete@example.com',
    athlete: { athleteId: DELETED_ATHLETE_ID },
    coachAthletes: [],
  } as unknown as AuthUser;
  // Neither the athlete nor one of their coaches
  const stranger = {
    userId: 999_001,
    email: 'stranger@example.com',
    athlete: null,
    coachAthletes: [],
  } as unknown as AuthUser;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const abilities = new CaslAbilityFactory();
    service = new StatisticsService(
      prisma,
      abilities,
      new TrainingLoadService(prisma, abilities),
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
  });

  /** An activity of the athlete, with what a test cares about */
  async function activity(
    externalId: string,
    start: string,
    data: {
      sport?: 'RUNNING' | 'TRAIL_RUNNING' | 'CYCLING';
      distance?: number;
      movingTime?: number;
      averageHeartrate?: number;
      averageGapSpeed?: number;
    } = {},
  ) {
    const startDate = new Date(start);
    return prisma.event.create({
      data: {
        name: externalId,
        type: 'ACTIVITY',
        startDate,
        // An hour of elapsed time, pauses included
        endDate: new Date(startDate.getTime() + 3600_000),
        athleteId: DELETED_ATHLETE_ID,
        activity: {
          create: {
            sport: 'RUNNING',
            distance: 10000,
            elevationGain: 100,
            movingTime: 3000,
            averageSpeed: 3,
            maxSpeed: 5,
            externalId,
            ...data,
          },
        },
      },
    });
  }

  const period = {
    athleteId: DELETED_ATHLETE_ID,
    from: new Date('2026-03-01T00:00:00Z'),
    to: new Date('2026-03-31T23:59:59Z'),
  };

  it('totals a period by sport, on the time in motion', async () => {
    await activity('run', '2026-03-10T08:00:00Z');
    await activity('ride', '2026-03-11T08:00:00Z', {
      sport: 'CYCLING',
      movingTime: 5000,
    });

    const { totals, sports, compared } = await service.getOverview(
      athlete,
      period,
    );
    expect(totals).toMatchObject({
      movingTime: 8000,
      distance: 20000,
      elevationGain: 200,
      count: 2,
    });
    // The most practised first
    expect(sports.map(({ sport }) => sport)).toEqual(['CYCLING', 'RUNNING']);
    expect(compared).toBeNull();
  });

  it('adds up the TRIMP load of the activities, without its other kinds', async () => {
    const run = await activity('run', '2026-03-10T08:00:00Z');
    const { eventActivityId } = (await prisma.eventActivity.findUnique({
      where: { eventId: run.eventId },
    }))!;
    for (const [type, value] of [
      ['TRIMP', 70],
      ['FOSTER_RPE', 300],
    ] as const) {
      const { trainingLoadCalculationId } =
        await prisma.trainingLoadCalculation.upsert({
          where: {
            athleteId_type: { athleteId: DELETED_ATHLETE_ID, type },
          },
          create: { athleteId: DELETED_ATHLETE_ID, type },
          update: {},
        });
      await prisma.trainingLoadEntry.create({
        data: {
          date: new Date('2026-03-10'),
          value,
          calculationId: trainingLoadCalculationId,
          activityId: eventActivityId,
        },
      });
    }
    const { totals } = await service.getOverview(athlete, period);
    expect(totals.load).toBe(70);
  });

  it('reads the sports of a group together', async () => {
    await activity('road', '2026-03-10T08:00:00Z');
    await activity('trail', '2026-03-11T08:00:00Z', {
      sport: 'TRAIL_RUNNING' as 'RUNNING',
    });
    await activity('ride', '2026-03-12T08:00:00Z', { sport: 'CYCLING' });

    const { totals, sports } = await service.getOverview(athlete, {
      ...period,
      group: 'RUNNING',
    });
    expect(totals.count).toBe(2);
    expect(sports.map(({ sport }) => sport).sort()).toEqual([
      'RUNNING',
      'TRAIL_RUNNING',
    ]);
  });

  it('compares a period with another, for one sport', async () => {
    await activity('now', '2026-03-10T08:00:00Z');
    await activity('before', '2026-02-10T08:00:00Z');
    await activity('other sport', '2026-02-11T08:00:00Z', {
      sport: 'CYCLING',
    });

    const { compared } = await service.getOverview(athlete, {
      ...period,
      sport: 'RUNNING' as SPORT_TYPE,
      compareFrom: new Date('2026-02-01T00:00:00Z'),
      compareTo: new Date('2026-02-28T23:59:59Z'),
    });
    expect(compared?.count).toBe(1);
  });

  it('buckets on the calendar of the athlete, empty buckets included', async () => {
    await prisma.user.update({
      where: { userId: DELETED_USER_ID },
      data: { timeZone: 'Pacific/Auckland' },
    });
    // Monday 16 March in Auckland, still Sunday in UTC
    await activity('monday', '2026-03-15T20:00:00Z');

    const { granularity, buckets } = await service.getVolume(
      athlete,
      {
        athleteId: DELETED_ATHLETE_ID,
        from: new Date('2026-02-28T12:00:00Z'),
        to: new Date('2026-05-30T12:00:00Z'),
      },
      new Date('2026-06-15T00:00:00Z'),
    );
    expect(granularity).toBe('week');
    const week = buckets.find(({ period }) => period === '2026-03-16');
    expect(week?.sports).toEqual([
      {
        sport: 'RUNNING',
        movingTime: 3000,
        distance: 10000,
        elevationGain: 100,
        count: 1,
      },
    ]);
    expect(
      buckets.find(({ period }) => period === '2026-03-23')?.sports,
    ).toEqual([]);
    // The period starts on 1 March there, a Sunday: its week is cut
    expect(buckets[0]).toMatchObject({ period: '2026-02-23', partial: true });
  });

  it('adds up the active days on the calendar of the athlete', async () => {
    await prisma.user.update({
      where: { userId: DELETED_USER_ID },
      data: { timeZone: 'Pacific/Auckland' },
    });
    await activity('monday', '2026-03-15T20:00:00Z');
    await activity('monday too', '2026-03-16T02:00:00Z');

    const { days } = await service.getDays(athlete, period);
    expect(days).toEqual([
      {
        date: '2026-03-16',
        movingTime: 6000,
        distance: 20000,
        elevationGain: 200,
        count: 2,
      },
    ]);
  });

  it('adds up the intensity, and reads efficiency on steady outings only', async () => {
    const steady = await activity('steady', '2026-03-10T08:00:00Z', {
      movingTime: 3600,
    });
    const hard = await activity('hard', '2026-03-12T08:00:00Z', {
      movingTime: 3600,
    });
    await prisma.eventActivity.update({
      where: { eventId: steady.eventId },
      data: {
        intensitySeconds: [3400, 200, 0],
        efficiencyFactor: 1.2,
        decouplingPercent: 3,
      },
    });
    await prisma.eventActivity.update({
      where: { eventId: hard.eventId },
      data: {
        intensitySeconds: [1800, 600, 1200],
        efficiencyFactor: 0.9,
        decouplingPercent: 12,
      },
    });

    const { buckets } = await service.getIntensity(
      athlete,
      {
        athleteId: DELETED_ATHLETE_ID,
        from: new Date('2026-01-01T00:00:00Z'),
        to: new Date('2026-12-31T00:00:00Z'),
      },
      new Date('2027-01-15T00:00:00Z'),
    );
    expect(buckets.find(({ period }) => period === '2026-03-01')).toMatchObject(
      {
        low: 5200,
        middle: 800,
        high: 1200,
        steadyCount: 1,
        efficiency: 1.2,
        decoupling: 3,
      },
    );
    expect(buckets.find(({ period }) => period === '2026-04-01')).toMatchObject(
      { low: 0, efficiency: null, steadyCount: 0 },
    );
  });

  it('finds the runs well beyond the longest of the month before', async () => {
    await activity('usual', '2026-03-01T08:00:00Z', { distance: 10000 });
    await activity('same', '2026-03-05T08:00:00Z', { distance: 10500 });
    await activity('far', '2026-03-10T08:00:00Z', { distance: 15000 });
    await activity('much later', '2026-05-20T08:00:00Z', { distance: 16000 });

    const { runs } = await service.getLongRuns(athlete, period);
    expect(runs).toEqual([
      expect.objectContaining({
        name: 'far',
        date: '2026-03-10',
        distance: 15000,
        longest: 10500,
      }),
    ]);
  });

  async function profile(
    eventId: number,
    kind: 'GRADE' | 'SPEED' | 'DRIFT_PACE' | 'DRIFT_GROUND_CONTACT',
    bin: number,
    seconds: number,
    value: number,
  ) {
    const { eventActivityId } = (await prisma.eventActivity.findUnique({
      where: { eventId },
    }))!;
    await prisma.activityProfileBin.create({
      data: { eventActivityId, kind, bin, seconds, value },
    });
  }

  it('returns ground contact drift only to the clients that ask for it', async () => {
    const run = await activity('contact', '2026-03-10T08:00:00Z');
    await profile(run.eventId, 'DRIFT_PACE', 0, 3600, 5);
    await profile(run.eventId, 'DRIFT_GROUND_CONTACT', 0, 3600, 10);
    const query = { ...period, sport: SPORT_TYPE.RUNNING };
    const pace = { kind: 'DRIFT_PACE', hours: 1, percent: 5 };
    const contact = { kind: 'DRIFT_GROUND_CONTACT', hours: 1, percent: 10 };

    // Apps released before this kind crash on it
    const before = await service.getDurability(athlete, query);
    expect(before.outings).toEqual([pace]);
    expect(before.series.map(({ kind }) => kind)).not.toContain(
      'DRIFT_GROUND_CONTACT',
    );

    const asked = await service.getDurability(athlete, {
      ...query,
      groundContact: true,
    });
    const { outings } = statisticsDurabilitySchema.parse(asked);
    expect(outings).toHaveLength(2);
    expect(outings).toEqual(expect.arrayContaining([pace, contact]));
  });

  it('lists the efficiency of each run, oldest first', async () => {
    const later = await activity('later', '2026-03-20T08:00:00Z');
    const earlier = await activity('earlier', '2026-03-05T08:00:00Z');
    await activity('no figures', '2026-03-10T08:00:00Z');
    await activity('ride', '2026-03-12T08:00:00Z', { sport: 'CYCLING' });
    await prisma.eventActivity.update({
      where: { eventId: later.eventId },
      data: {
        flatSpeedPerWatt: 0.0135,
        powerEfficiencyFactor: 2.1,
        efficiencyFactor: 1.4,
        decouplingPercent: 3.2,
        // 50 minutes, 85 % below the first threshold
        intensitySeconds: [2550, 300, 150],
      },
    });
    await prisma.eventActivity.update({
      where: { eventId: earlier.eventId },
      data: {
        flatSpeedPerWatt: 0.013,
        efficiencyFactor: 1.35,
        intensitySeconds: [1500, 1000, 500],
      },
    });
    await prisma.athleteMetric.deleteMany({
      where: { athleteId: DELETED_ATHLETE_ID },
    });
    // The weight of the day: 72 kg after the first run, 70 kg before it is
    // logged for the second
    await prisma.athleteMetric.createMany({
      data: [
        {
          athleteId: DELETED_ATHLETE_ID,
          type: 'WEIGHT',
          date: new Date('2026-03-10'),
          value: 72,
        },
        {
          athleteId: DELETED_ATHLETE_ID,
          type: 'WEIGHT',
          date: new Date('2026-03-18'),
          value: 70,
        },
      ],
    });

    const result = await service.getEfficiency(athlete, {
      ...period,
      sport: 'RUNNING' as SPORT_TYPE,
    });
    expect(result.hasWeight).toBe(true);
    expect(result.runs).toEqual([
      expect.objectContaining({
        name: 'earlier',
        steady: false,
        factor: 1.35,
        powerFactor: null,
        // Before any weight: the first one logged
        effectiveness: expect.closeTo(0.013 * 72, 9),
        decoupling: null,
      }),
      expect.objectContaining({
        name: 'later',
        steady: true,
        factor: 1.4,
        powerFactor: 2.1,
        effectiveness: expect.closeTo(0.0135 * 70, 9),
        decoupling: 3.2,
      }),
    ]);

    await prisma.athleteMetric.deleteMany({
      where: { athleteId: DELETED_ATHLETE_ID },
    });
    const noWeight = await service.getEfficiency(athlete, {
      ...period,
      sport: 'RUNNING' as SPORT_TYPE,
    });
    expect(noWeight.hasWeight).toBe(false);
    expect(noWeight.runs.map((run) => run.effectiveness)).toEqual([null, null]);

    await expect(
      service.getEfficiency(stranger, {
        ...period,
        sport: 'RUNNING' as SPORT_TYPE,
      }),
    ).rejects.toThrow();
  });

  it('reads road and trail runs together when no sport is chosen', async () => {
    const figures = { efficiencyFactor: 1.4 };
    for (const [name, day, sport] of [
      ['road', '05', 'RUNNING'],
      ['trail', '10', 'TRAIL_RUNNING'],
      ['ride', '12', 'CYCLING'],
    ] as const) {
      const { eventId } = await activity(name, `2026-03-${day}T08:00:00Z`, {
        sport,
      });
      await prisma.eventActivity.update({ where: { eventId }, data: figures });
    }
    const names = async (filter: {
      sport?: SPORT_TYPE;
      group?: 'RUNNING' | 'CYCLING';
    }) =>
      (await service.getEfficiency(athlete, { ...period, ...filter })).runs.map(
        (run) => run.name,
      );

    // The most practised running sport alone would hide the other runs
    expect(await names({})).toEqual(['road', 'trail']);
    expect(await names({ group: 'RUNNING' })).toEqual(['road', 'trail']);
    expect(await names({ sport: 'TRAIL_RUNNING' as SPORT_TYPE })).toEqual([
      'trail',
    ]);
    // A ride has no such figure, whatever its columns hold
    expect(await names({ group: 'CYCLING' })).toEqual([]);
    expect(await names({ sport: 'CYCLING' as SPORT_TYPE })).toEqual([]);
  });

  it('reads the median vertical speed of a slope across activities', async () => {
    for (const [index, value] of [600, 700, 800].entries()) {
      const session = await activity(
        `climb ${index}`,
        `2026-03-1${index}T08:00:00Z`,
      );
      await profile(session.eventId, 'GRADE', 10, 600, value);
      // In passing: too short to count
      await profile(session.eventId, 'GRADE', 20, 10, 900);
    }
    const { bins, classes } = await service.getTerrain(athlete, {
      ...period,
      sport: 'RUNNING' as SPORT_TYPE,
    });
    expect(bins).toEqual([
      { bin: 10, low: 650, median: 700, high: 750, count: 3 },
    ]);
    // 100 + 116.7 + 133.3 m at 10%, and the passing bits above 20%
    expect(classes[0].from).toBe(10);
    expect(classes[0].climbed).toBeCloseTo(350, 0);
  });

  it('wants several activities before showing a slope', async () => {
    const session = await activity('once', '2026-03-10T08:00:00Z');
    await profile(session.eventId, 'GRADE', 10, 600, 700);
    const { bins } = await service.getTerrain(athlete, {
      ...period,
      sport: 'RUNNING' as SPORT_TYPE,
    });
    expect(bins).toEqual([]);
  });

  it('reads heart rate by speed, in km/h', async () => {
    for (const [index, value] of [140, 150, 160].entries()) {
      const session = await activity(
        `run ${index}`,
        `2026-03-1${index}T08:00:00Z`,
      );
      await profile(session.eventId, 'SPEED', 21, 600, value);
    }
    expect(
      await service.getCardiacCost(athlete, {
        ...period,
        sport: 'RUNNING' as SPORT_TYPE,
      }),
    ).toEqual({
      unit: 'speed',
      bins: [{ bin: 10.5, low: 145, median: 150, high: 155, count: 3 }],
    });
  });

  it('reads recovery from one source of HRV, with the week before', async () => {
    const metric = (
      type: 'RMSSD' | 'HRV_LAST_NIGHT_AVG' | 'HR_REST',
      date: string,
      value: number,
    ) =>
      prisma.athleteMetric.create({
        data: {
          type,
          date: new Date(date),
          value,
          athleteId: DELETED_ATHLETE_ID,
        },
      });
    await metric('HRV_LAST_NIGHT_AVG', '2026-02-26', 60);
    await metric('HRV_LAST_NIGHT_AVG', '2026-03-02', 62);
    await metric('RMSSD', '2026-03-02', 95);
    await metric('HR_REST', '2026-03-02', 48);

    const { days } = await service.getRecovery(athlete, period);
    expect(days).toEqual([
      { date: '2026-02-26', hrv: 60, restingHeartrate: null, sleepHours: null },
      { date: '2026-03-02', hrv: 62, restingHeartrate: 48, sleepHours: null },
    ]);
  });

  it('weighs averages by the time in motion', async () => {
    await activity('long', '2026-03-10T08:00:00Z', {
      movingTime: 9000,
      distance: 18000,
      averageHeartrate: 140,
      averageGapSpeed: 2,
    });
    await activity('short', '2026-03-11T08:00:00Z', {
      movingTime: 1000,
      distance: 4000,
      averageHeartrate: 180,
    });

    const { buckets } = await service.getTrends(athlete, {
      athleteId: DELETED_ATHLETE_ID,
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-12-31T00:00:00Z'),
      sport: 'RUNNING' as SPORT_TYPE,
    });
    const march = buckets.find(({ period }) => period === '2026-03-01');
    expect(march).toMatchObject({
      count: 2,
      distancePerActivity: 11000,
      averageSpeed: 2.2,
      averageHeartrate: 144,
      // Only the activity that has the figure counts
      averageGapSpeed: 2,
    });
    expect(buckets.find(({ period }) => period === '2026-04-01')).toMatchObject(
      { count: 0, averageSpeed: null },
    );
  });

  it('offers the sports of the athlete, the most practised first', async () => {
    await activity('ride', '2026-03-11T08:00:00Z', {
      sport: 'CYCLING',
      movingTime: 90000,
    });
    const { sports, firstActivityDate } = await service.getFilters(
      athlete,
      DELETED_ATHLETE_ID,
    );
    expect(sports).toEqual(['CYCLING', 'RUNNING']);
    // The fixture's run
    expect(firstActivityDate?.toISOString()).toBe('2026-01-06T00:00:00.000Z');
  });

  async function trimp(eventId: number, date: string, value: number) {
    const { eventActivityId } = (await prisma.eventActivity.findUnique({
      where: { eventId },
    }))!;
    const { trainingLoadCalculationId } =
      await prisma.trainingLoadCalculation.upsert({
        where: {
          athleteId_type: { athleteId: DELETED_ATHLETE_ID, type: 'TRIMP' },
        },
        create: { athleteId: DELETED_ATHLETE_ID, type: 'TRIMP' },
        update: {},
      });
    await prisma.trainingLoadEntry.create({
      data: {
        date: new Date(date),
        value,
        calculationId: trainingLoadCalculationId,
        activityId: eventActivityId,
      },
    });
  }

  it('keeps POWER_TSS out of the session-RPE load curve', async () => {
    const run = await activity('run', '2026-03-10T08:00:00Z');
    await trimp(run.eventId, '2026-03-10', 100);
    const { eventActivityId } = (await prisma.eventActivity.findUnique({
      where: { eventId: run.eventId },
    }))!;
    // The same day also carries a session-RPE load and a POWER_TSS load: the
    // curve must report TRIMP as load and RPE as sessionRpe — POWER_TSS
    // belongs to neither bucket (#246 review; named readers come later).
    for (const [type, value] of [
      ['FOSTER_RPE', 300],
      ['POWER_TSS', 50],
    ] as const) {
      const { trainingLoadCalculationId } =
        await prisma.trainingLoadCalculation.upsert({
          where: { athleteId_type: { athleteId: DELETED_ATHLETE_ID, type } },
          create: { athleteId: DELETED_ATHLETE_ID, type },
          update: {},
        });
      await prisma.trainingLoadEntry.create({
        data: {
          date: new Date('2026-03-10'),
          value,
          calculationId: trainingLoadCalculationId,
          activityId: eventActivityId,
        },
      });
    }
    const point = (
      await service.getLoad(athlete, period, new Date('2026-06-01T00:00:00Z'))
    ).points.find(({ date }) => date === '2026-03-10')!;
    expect(point.load).toBe(100);
    expect(point.sessionRpe).toBe(300);
  });

  it('gives weeks of load on long periods, with their last day of form', async () => {
    const run = await activity('run', '2025-03-10T08:00:00Z');
    await trimp(run.eventId, '2025-03-10', 100);
    const long = await service.getLoad(
      athlete,
      {
        athleteId: DELETED_ATHLETE_ID,
        from: new Date('2024-01-01T00:00:00Z'),
        to: new Date('2026-01-01T00:00:00Z'),
      },
      new Date('2026-06-01T00:00:00Z'),
    );
    expect(long.granularity).toBe('week');
    expect(long.points.length).toBeLessThan(110);
    expect(long.points.find(({ date }) => date === '2025-03-10')?.load).toBe(
      100,
    );
  });

  it('runs fitness from the first load of the sport asked for', async () => {
    const run = await activity('run', '2026-01-10T08:00:00Z');
    await trimp(run.eventId, '2026-01-10', 100);
    const ride = await activity('ride', '2026-03-10T08:00:00Z', {
      sport: 'CYCLING',
    });
    await trimp(ride.eventId, '2026-03-10', 50);
    const now = new Date('2026-06-01T00:00:00Z');

    const point = async (sport?: SPORT_TYPE) =>
      (await service.getLoad(athlete, { ...period, sport }, now)).points.find(
        ({ date }) => date === '2026-03-10',
      )!;
    const all = await point();
    const running = await point('RUNNING' as SPORT_TYPE);
    const cycling = await point('CYCLING' as SPORT_TYPE);

    // The January load, read from a period that starts in March
    expect(running.ctl).toBeGreaterThan(0);
    expect(running.load).toBe(0);
    expect(cycling.load).toBe(50);
    expect(running.ctl + cycling.ctl).toBeCloseTo(all.ctl, 0);
  });

  it('reads the monotony of the last week', async () => {
    const now = new Date('2026-03-10T12:00:00Z');
    for (const day of [3, 4, 5, 6, 7, 8, 9]) {
      const session = await activity(`day ${day}`, `2026-03-0${day}T08:00:00Z`);
      await trimp(session.eventId, `2026-03-0${day}`, day === 9 ? 80 : 60);
    }
    const { monotony } = await service.getLoad(
      athlete,
      {
        athleteId: DELETED_ATHLETE_ID,
        from: period.from,
        to: now,
        sport: 'RUNNING' as SPORT_TYPE,
      },
      now,
    );
    // The week to today: 60 five times, then 80 and a rest day
    expect(monotony).toBeCloseTo(2.34, 1);
  });

  it('gives the monotony and strain of each completed week', async () => {
    for (const day of [3, 4, 5, 6, 7, 8, 10, 11]) {
      const session = await activity(
        `day ${day}`,
        `2026-03-${String(day).padStart(2, '0')}T08:00:00Z`,
      );
      await trimp(
        session.eventId,
        `2026-03-${String(day).padStart(2, '0')}`,
        day === 8 ? 80 : 60,
      );
    }
    // Saturday: the week of 9 March is not over
    const now = new Date('2026-03-14T12:00:00Z');
    const { weeks } = await service.getLoad(
      athlete,
      { ...period, sport: 'RUNNING' as SPORT_TYPE },
      now,
    );
    // The week that ends on 1 March is in the period, an empty one
    expect(weeks.map(({ start }) => start)).toEqual([
      '2026-02-23',
      '2026-03-02',
    ]);
    expect(weeks[0]).toMatchObject({ load: 0, monotony: null, strain: null });
    // A rest day on Monday, 60 five times, then 80
    const mean = 380 / 7;
    const sd = Math.sqrt(
      (mean ** 2 + 5 * (60 - mean) ** 2 + (80 - mean) ** 2) / 7,
    );
    expect(weeks[1].loads).toEqual([0, 60, 60, 60, 60, 60, 80]);
    expect(weeks[1].load).toBe(380);
    expect(weeks[1].monotony).toBeCloseTo(mean / sd, 2);
    expect(weeks[1].strain).toBe(Math.round((380 * mean) / sd));
    // The weeks before hold no load: nothing to compare with
    expect(weeks[1].highMonotony).toBe(false);
  });

  it('marks races, and how much history backs the curve', async () => {
    const race = await activity('race', '2026-03-15T08:00:00Z');
    await prisma.eventActivity.update({
      where: { eventId: race.eventId },
      data: { isRace: true },
    });
    await trimp(race.eventId, '2026-03-15', 80);
    const { races, historyDays } = await service.getLoad(
      athlete,
      period,
      new Date('2026-06-01T00:00:00Z'),
    );
    expect(races).toEqual(['2026-03-15']);
    // From the fixture's load of 6 January to the end of the period
    expect(historyDays).toBe(84);
  });

  it('reads load, races and today on the calendar of the athlete', async () => {
    await prisma.user.update({
      where: { userId: DELETED_USER_ID },
      data: { timeZone: 'Pacific/Auckland' },
    });
    // Sunday 15 March in Auckland, still Saturday in UTC
    const race = await activity('race', '2026-03-14T20:00:00Z');
    await prisma.eventActivity.update({
      where: { eventId: race.eventId },
      data: { isRace: true },
    });
    await trimp(race.eventId, '2026-03-15', 80);
    // Monday morning in Auckland, still Sunday in UTC
    const now = new Date('2026-03-15T20:00:00Z');

    const { races, points } = await service.getLoad(
      athlete,
      {
        athleteId: DELETED_ATHLETE_ID,
        from: new Date('2026-03-01T00:00:00Z'),
        to: new Date('2026-03-16T00:00:00Z'),
        sport: 'RUNNING' as SPORT_TYPE,
      },
      now,
    );
    expect(races).toEqual(['2026-03-15']);
    expect(points.find(({ date }) => date === '2026-03-15')?.load).toBe(80);
    expect(points.at(-1)?.date).toBe('2026-03-16');
  });

  it('never reads the recording of an activity', async () => {
    const queries = jest.spyOn(prisma, '$queryRaw');
    await service.getOverview(athlete, period);
    await service.getVolume(athlete, period);
    await service.getTrends(athlete, {
      ...period,
      sport: 'RUNNING' as SPORT_TYPE,
    });
    await service.getFilters(athlete, DELETED_ATHLETE_ID);
    const sql = queries.mock.calls
      .map(([template]) => (template as TemplateStringsArray).join(' '))
      .join(' ');
    queries.mockRestore();
    expect(sql).not.toMatch(/stream|a\.\*|SELECT \*/);
  });

  it('refuses the sections of an athlete the user cannot read', async () => {
    await expect(service.getVolume(stranger, period)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.getOverview(stranger, period)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      service.getFilters(stranger, DELETED_ATHLETE_ID),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
