import { RECORD_TYPE, SPORT_TYPE } from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { RecordService } from './record.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

describe('RecordService (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: RecordService;
  const athlete = {
    userId: DELETED_USER_ID,
    email: 'athlete@example.com',
    athlete: { athleteId: DELETED_ATHLETE_ID },
  } as AuthUser;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    // Reading one's own records needs no ability
    service = new RecordService(prisma, {} as CaslAbilityFactory);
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

  it('keeps the best record of each period, with its activity', async () => {
    // The fixture's run (event 3002, "Run", activity 3501)
    const record = (date: string, value: number) =>
      prisma.record.create({
        data: {
          type: 'SPEED',
          distance: 1000,
          value,
          date: new Date(date),
          athleteId: DELETED_ATHLETE_ID,
          eventActivityId: 3501,
        },
      });
    await prisma.record.deleteMany();
    await record('2025-06-01', 240);
    await record('2026-03-01', 250);
    await record('2026-04-01', 245);
    await prisma.record.create({
      data: {
        type: 'POWER',
        duration: 300,
        value: 280,
        date: new Date('2026-04-01'),
        athleteId: DELETED_ATHLETE_ID,
        eventActivityId: 3501,
      },
    });

    const allTime = await service.getRecords(athlete, { sport: 'RUNNING' });
    expect(
      allTime.map((r) => [r.type, r.distance, r.duration, r.value]),
    ).toEqual(
      expect.arrayContaining([
        ['SPEED', 1000, null, 240],
        ['POWER', null, 300, 280],
      ]),
    );
    expect(allTime).toHaveLength(2);
    expect(allTime[0]).toMatchObject({ eventId: 3002, activityName: 'Run' });

    const season = await service.getRecords(athlete, {
      sport: 'RUNNING',
      from: new Date('2026-01-01'),
      to: new Date('2027-01-01'),
    });
    expect(season.find((r) => r.type === 'SPEED')?.value).toBe(245);
    expect(await service.getRecords(athlete, { sport: 'CYCLING' })).toEqual([]);
  });

  it('keeps climbing speed records by duration', async () => {
    await prisma.record.deleteMany();
    await prisma.record.create({
      data: {
        type: 'VERTICAL_SPEED',
        duration: 1200,
        value: 1150,
        date: new Date('2026-11-05'),
        athleteId: DELETED_ATHLETE_ID,
        eventActivityId: 3501,
      },
    });
    const [vam] = await service.getRecords(athlete, { sport: 'RUNNING' });
    expect(vam).toMatchObject({
      type: 'VERTICAL_SPEED',
      duration: 1200,
      distance: null,
      value: 1150,
    });
  });

  it('lists the sports with records, the most frequent first', async () => {
    // Two rides next to the fixture's run
    for (const id of [1, 2]) {
      const event = await prisma.event.create({
        data: {
          name: `Ride ${id}`,
          type: 'ACTIVITY',
          startDate: new Date('2026-02-01'),
          endDate: new Date('2026-02-01'),
          athleteId: DELETED_ATHLETE_ID,
          activity: {
            create: {
              sport: 'CYCLING',
              distance: 20000,
              elevationGain: 0,
              movingTime: 2400,
              averageSpeed: 8,
              maxSpeed: 12,
              externalId: `ride-${id}`,
            },
          },
        },
        include: { activity: true },
      });
      await prisma.record.create({
        data: {
          type: 'SPEED',
          distance: 1000,
          value: 120,
          date: event.startDate,
          athleteId: DELETED_ATHLETE_ID,
          eventActivityId: event.activity!.eventActivityId,
        },
      });
    }

    expect(await service.getRecordSports(athlete)).toEqual([
      'CYCLING',
      'RUNNING',
    ]);
  });

  describe('virtual cycling segregation', () => {
    async function seedRides() {
      await prisma.record.deleteMany();
      const ride = async (
        sport: 'CYCLING' | 'VIRTUAL_RIDE',
        year: number,
        watts: number,
        seconds: number,
      ) => {
        const date = new Date(`${year}-06-01T12:00:00Z`);
        const event = await prisma.event.create({
          data: {
            name: `${sport} ${year}`,
            type: 'ACTIVITY',
            startDate: date,
            endDate: date,
            athleteId: DELETED_ATHLETE_ID,
            activity: {
              create: {
                sport,
                distance: 5000,
                elevationGain: 0,
                movingTime: seconds,
                averageSpeed: 5000 / seconds,
                maxSpeed: 20,
                externalId: `segregation-${sport}-${year}`,
              },
            },
          },
          include: { activity: true },
        });
        await prisma.record.createMany({
          data: [
            { type: 'POWER' as const, duration: 300, value: watts },
            { type: 'SPEED' as const, distance: 5000, value: seconds },
          ].map((record) => ({
            ...record,
            date,
            athleteId: DELETED_ATHLETE_ID,
            eventActivityId: event.activity!.eventActivityId,
          })),
        });
        return event;
      };
      await ride('CYCLING', 2025, 300, 650);
      const outdoor = await ride('CYCLING', 2026, 310, 600);
      await ride('VIRTUAL_RIDE', 2025, 500, 450);
      const virtual = await ride('VIRTUAL_RIDE', 2026, 600, 300);
      return { outdoor, virtual };
    }

    it('keeps faster virtual records out of unfiltered and outdoor queries', async () => {
      const { outdoor, virtual } = await seedRides();
      const unfiltered = await service.getRecords(athlete, {});
      expect(unfiltered).toHaveLength(2);
      expect(
        unfiltered.every((record) => record.eventId === outdoor.eventId),
      ).toBe(true);
      expect(await service.getRecords(athlete, { sport: 'CYCLING' })).toEqual(
        unfiltered,
      );
      const simulated = await service.getRecords(athlete, {
        sport: 'VIRTUAL_RIDE',
      });
      expect(simulated).toHaveLength(2);
      expect(
        simulated.every((record) => record.eventId === virtual.eventId),
      ).toBe(true);
      expect(simulated.find((record) => record.type === 'SPEED')?.value).toBe(
        300,
      );
      expect(simulated.find((record) => record.type === 'POWER')?.value).toBe(
        600,
      );
    });

    it('preserves separate virtual history and record-effort lists', async () => {
      await seedRides();
      const history = await service.getHistory(athlete, {
        sport: 'VIRTUAL_RIDE',
      });
      expect(history.years).toHaveLength(4);
      expect(history.podium).toHaveLength(4);
      expect(
        [...history.years, ...history.podium].every((record) =>
          record.activityName?.startsWith('VIRTUAL_RIDE'),
        ),
      ).toBe(true);
      const efforts = await service.getEfforts(athlete, {
        sport: SPORT_TYPE.VIRTUAL_RIDE,
        type: RECORD_TYPE.SPEED,
        distance: 5000,
      });
      expect(efforts.map((record) => record.value)).toEqual([300, 450]);
    });

    it('keeps simulated power out of outdoor year-review records', async () => {
      await seedRides();
      const reader = new RecordService(prisma, new CaslAbilityFactory());
      const records = await reader.getPeriodBests(
        athlete,
        DELETED_ATHLETE_ID,
        new Date('2026-01-01'),
        new Date('2027-01-01'),
      );
      expect(records).toEqual([
        expect.objectContaining({
          family: 'RIDE',
          type: 'POWER',
          value: 310,
          previous: 300,
        }),
      ]);
    });
  });

  describe('modelled FTP', () => {
    const now = new Date('2026-11-16T10:00:00Z');
    const power = (
      eventActivityId: number,
      duration: number,
      value: number,
      date = '2026-11-01',
    ) =>
      prisma.record.create({
        data: {
          type: 'POWER',
          duration,
          value,
          date: new Date(date),
          athleteId: DELETED_ATHLETE_ID,
          eventActivityId,
        },
      });

    const ride = async () => {
      const event = await prisma.event.create({
        data: {
          name: 'Ride',
          type: 'ACTIVITY',
          startDate: new Date('2026-11-02'),
          endDate: new Date('2026-11-02'),
          athleteId: DELETED_ATHLETE_ID,
          activity: {
            create: {
              sport: 'VIRTUAL_RIDE',
              distance: 30000,
              elevationGain: 0,
              movingTime: 3600,
              averageSpeed: 8,
              maxSpeed: 12,
              externalId: 'ride-ftp',
            },
          },
        },
        include: { activity: true },
      });
      return event.activity!.eventActivityId;
    };

    beforeEach(() => prisma.record.deleteMany());

    it('reads running and cycling apart, from the last 90 days', async () => {
      const rideId = await ride();
      // The fixture's run is activity 3501
      await power(3501, 1200, 335);
      await power(3501, 1200, 400, '2026-08-01'); // too old
      await power(3501, 300, 360); // too short to count
      await power(rideId, 3600, 250);
      await power(rideId, 1200, 260);

      const modeled = await service.getModeledMetrics(athlete, undefined, now);
      expect(modeled.days).toBe(90);
      expect(modeled.from).toEqual(new Date('2026-08-18T00:00:00Z'));
      expect(modeled.ftpRunning).toMatchObject({
        value: 318,
        duration: 1200,
        power: 335,
        eventId: 3002,
        activityName: 'Run',
      });
      expect(modeled.ftpCycling).toMatchObject({ value: 250, duration: 3600 });
    });

    it('leaves out an excluded effort', async () => {
      await power(3501, 1200, 335);
      await prisma.recordExclusion.create({
        data: { eventActivityId: 3501, type: 'POWER', duration: 1200 },
      });
      const modeled = await service.getModeledMetrics(athlete, undefined, now);
      expect(modeled.ftpRunning).toBeNull();
      expect(modeled.ftpCycling).toBeNull();
    });
  });

  describe('power estimation', () => {
    const now = new Date('2026-11-16T10:00:00Z');

    const power = (
      eventActivityId: number,
      duration: number,
      value: number,
      date = '2026-11-01',
    ) =>
      prisma.record.create({
        data: {
          type: 'POWER',
          duration,
          value,
          date: new Date(date),
          athleteId: DELETED_ATHLETE_ID,
          eventActivityId,
        },
      });

    const ride = async () => {
      const event = await prisma.event.create({
        data: {
          name: 'Ride',
          type: 'ACTIVITY',
          startDate: new Date('2026-11-02'),
          endDate: new Date('2026-11-02'),
          athleteId: DELETED_ATHLETE_ID,
          activity: {
            create: {
              sport: 'VIRTUAL_RIDE',
              distance: 30000,
              elevationGain: 0,
              movingTime: 3600,
              averageSpeed: 8,
              maxSpeed: 12,
              externalId: 'ride-pe',
            },
          },
        },
        include: { activity: true },
      });
      return event.activity!.eventActivityId;
    };

    beforeEach(() => prisma.record.deleteMany());

    it("estimates CP, W' and Pmax from the cycling power bests", async () => {
      const rideId = await ride();
      // Bests in the 5-30 min window + short efforts for Pmax
      await power(rideId, 300, 317);
      await power(rideId, 600, 283);
      await power(rideId, 1200, 267);
      await power(rideId, 1800, 261);
      await power(rideId, 60, 850);
      await power(rideId, 30, 950);

      const est = await service.getPowerEstimation(athlete, undefined, now);
      expect(est.days).toBe(90);
      expect(est.from).toEqual(new Date('2026-08-18T00:00:00Z'));
      expect(est.efforts).toBe(4); // the four 5-30 min bests
      expect(est.critical).toBeGreaterThan(245);
      expect(est.critical).toBeLessThan(255);
      expect(est.reserve).toBeGreaterThan(18); // kJ, not J
      expect(est.reserve).toBeLessThan(23);
      expect(est.criticalMargin).not.toBeNull();
      expect(est.reserveMargin).not.toBeNull();
      expect(est.pmax).not.toBeNull();
      expect(est.pmax!).toBeGreaterThan(700);
      // Review #378: each suggested value carries its source efforts.
      expect(est.sources.critical.map((s) => s.duration)).toEqual([
        300, 600, 1200, 1800,
      ]);
      expect(est.sources.reserve).toEqual(est.sources.critical);
      expect(est.sources.critical[0].power).toBe(317);
      expect(est.sources.critical[0].date).toBeInstanceOf(Date);
      expect(est.sources.pmax.map((s) => s.duration)).toEqual([30, 60]);
      expect(est.sources.pmax[1].power).toBe(850);
    });

    it('returns nulls when too few efforts fall in the window', async () => {
      const rideId = await ride();
      await power(rideId, 300, 317);
      await power(rideId, 600, 283); // only two -> below the four-effort floor
      const est = await service.getPowerEstimation(athlete, undefined, now);
      expect(est.critical).toBeNull();
      expect(est.reserve).toBeNull();
      expect(est.pmax).toBeNull();
      expect(est.efforts).toBe(0);
      // No suggestion -> no source efforts either.
      expect(est.sources.critical).toEqual([]);
      expect(est.sources.reserve).toEqual([]);
      expect(est.sources.pmax).toEqual([]);
    });

    it('leaves out an excluded effort', async () => {
      const rideId = await ride();
      await power(rideId, 300, 317);
      await power(rideId, 600, 283);
      await power(rideId, 900, 272);
      await power(rideId, 1200, 267);
      await power(rideId, 1800, 261);
      await prisma.recordExclusion.create({
        data: { eventActivityId: rideId, type: 'POWER', duration: 600 },
      });
      const est = await service.getPowerEstimation(athlete, undefined, now);
      expect(est.efforts).toBe(4); // the 600 s best is excluded
      expect(est.critical).not.toBeNull();
      // The excluded effort never reaches the suggested values' sources.
      expect(est.sources.critical.map((s) => s.duration)).not.toContain(600);
    });

    it('ignores running records, cycling modalities only', async () => {
      // The fixture's run is activity 3501 (RUNNING)
      await power(3501, 300, 317);
      await power(3501, 1200, 267);
      await power(3501, 1800, 261);
      const est = await service.getPowerEstimation(athlete, undefined, now);
      expect(est.critical).toBeNull();
      expect(est.efforts).toBe(0);
    });
  });

  describe('running economy', () => {
    const now = new Date('2026-11-16T10:00:00Z');
    /** A steady run: a sample a second for 15 minutes */
    const steadyRun = (speed: number, watts: number) => ({
      time: [{ s: 0, i: 900 }],
      distance: Array.from({ length: 900 }, (_, i) => i * speed),
      watts: [{ r: 900, v: watts }],
    });
    const addRun = async (
      id: number,
      stream: object,
      {
        elevationGain = 20,
        sport = 'RUNNING',
        date = '2026-11-01',
        averageWatts = 320 as number | null,
      } = {},
    ) =>
      prisma.event.create({
        data: {
          name: `Run ${id}`,
          type: 'ACTIVITY',
          startDate: new Date(date),
          endDate: new Date(date),
          athleteId: DELETED_ATHLETE_ID,
          activity: {
            create: {
              sport: sport as 'RUNNING',
              distance: 3600,
              elevationGain,
              movingTime: 900,
              averageSpeed: 4,
              maxSpeed: 5,
              externalId: `economy-${id}`,
              averageWatts,
              stream,
            },
          },
        },
      });

    it('takes the median of the flat runs with power', async () => {
      await addRun(1, steadyRun(4, 320)); // 80 J/m
      await addRun(2, steadyRun(4, 328)); // 82 J/m
      await addRun(3, steadyRun(3.5, 315), { sport: 'TRAIL_RUNNING' }); // 90 J/m
      await addRun(4, steadyRun(4, 400), { elevationGain: 200 }); // hilly
      await addRun(5, steadyRun(4, 400), { date: '2026-07-01' }); // too old
      // No power in the stream: left out
      await addRun(6, {
        time: [{ s: 0, i: 900 }],
        distance: steadyRun(4, 0).distance,
      });

      expect(
        await service.getRunningEconomy(athlete, undefined, now),
      ).toMatchObject({ value: 82, activities: 3, days: 90 });
    });

    it('reads power from the stream when the summary has none', async () => {
      // Suunto leaves average_watts empty
      await addRun(1, steadyRun(4, 320), { averageWatts: null });
      await addRun(2, steadyRun(4, 328), { averageWatts: null });
      await addRun(3, steadyRun(4, 336), { averageWatts: null });
      expect(
        await service.getRunningEconomy(athlete, undefined, now),
      ).toMatchObject({ value: 82, activities: 3 });
    });

    it('reads the most recent flat runs only', async () => {
      // 14 runs at 80 J/m, then 2 older ones at 100 J/m out of the 12
      for (let day = 1; day <= 14; day++)
        await addRun(day, steadyRun(4, 320), {
          date: `2026-11-${String(day).padStart(2, '0')}`,
        });
      await addRun(20, steadyRun(4, 400), { date: '2026-10-01' });
      await addRun(21, steadyRun(4, 400), { date: '2026-10-02' });
      expect(
        await service.getRunningEconomy(athlete, undefined, now),
      ).toMatchObject({ value: 80, activities: 12 });
    });

    it('needs three flat runs', async () => {
      await addRun(1, steadyRun(4, 320));
      await addRun(2, steadyRun(4, 328));
      expect(
        await service.getRunningEconomy(athlete, undefined, now),
      ).toBeNull();
    });
  });

  describe('exclusions', () => {
    const owner = {
      ...athlete,
      coachAthletes: [],
    } as unknown as AuthUser;
    const stranger = {
      userId: 999,
      email: 'stranger@example.com',
      coachAthletes: [],
    } as unknown as AuthUser;

    /** Two runs: the fixture's and a slower one, each with a pace and a heart rate record. */
    async function seed() {
      await prisma.recordExclusion.deleteMany();
      await prisma.record.deleteMany();
      const event = await prisma.event.create({
        data: {
          name: 'Slower run',
          type: 'ACTIVITY',
          startDate: new Date('2025-02-01'),
          endDate: new Date('2025-02-01'),
          athleteId: DELETED_ATHLETE_ID,
          activity: {
            create: {
              sport: 'RUNNING',
              distance: 5000,
              elevationGain: 0,
              movingTime: 1500,
              averageSpeed: 3,
              maxSpeed: 4,
              externalId: 'slower-run',
            },
          },
        },
        include: { activity: true },
      });
      const slower = event.activity!.eventActivityId;
      const records = (
        eventActivityId: number,
        date: string,
        pace: number,
        heartRate: number,
      ) =>
        prisma.record.createMany({
          data: [
            { type: 'SPEED' as const, distance: 1000, value: pace },
            { type: 'SPEED' as const, distance: 5000, value: pace * 5 },
            { type: 'HEARTRATE' as const, duration: 60, value: heartRate },
          ].map((record) => ({
            ...record,
            date: new Date(date),
            athleteId: DELETED_ATHLETE_ID,
            eventActivityId,
          })),
        });
      await records(3501, '2026-01-06', 100, 210);
      await records(slower, '2025-02-01', 240, 180);
      return slower;
    }

    const best = async () =>
      Object.fromEntries(
        (await service.getRecords(athlete, { sport: 'RUNNING' })).map((r) => [
          `${r.type}:${r.distance ?? r.duration}`,
          r.value,
        ]),
      );

    beforeEach(() => {
      service = new RecordService(prisma, new CaslAbilityFactory());
    });

    it('leaves out one effort, a record type or a whole activity', async () => {
      await seed();
      expect(await best()).toEqual({
        'SPEED:1000': 100,
        'SPEED:5000': 500,
        'HEARTRATE:60': 210,
      });

      const effort = await service.createExclusion(owner, {
        eventActivityId: 3501,
        type: 'SPEED' as never,
        distance: 1000,
      });
      expect(await best()).toEqual({
        'SPEED:1000': 240,
        'SPEED:5000': 500,
        'HEARTRATE:60': 210,
      });

      const metric = await service.createExclusion(owner, {
        eventActivityId: 3501,
        type: 'SPEED' as never,
      });
      expect(await best()).toEqual({
        'SPEED:1000': 240,
        'SPEED:5000': 1200,
        'HEARTRATE:60': 210,
      });

      await service.createExclusion(owner, { eventActivityId: 3501 });
      expect((await best())['HEARTRATE:60']).toBe(180);

      await service.deleteExclusion(owner, effort.recordExclusionId);
      await service.deleteExclusion(owner, metric.recordExclusionId);
      expect(
        await service.getExclusions(athlete, { sport: 'RUNNING' }),
      ).toHaveLength(1);
    });

    it('survives the records being computed again', async () => {
      await seed();
      await service.createExclusion(owner, { eventActivityId: 3501 });
      await prisma.record.deleteMany({ where: { eventActivityId: 3501 } });
      await prisma.record.create({
        data: {
          type: 'SPEED',
          distance: 1000,
          value: 100,
          date: new Date('2026-01-06'),
          athleteId: DELETED_ATHLETE_ID,
          eventActivityId: 3501,
        },
      });
      expect((await best())['SPEED:1000']).toBe(240);
    });

    it('does not repeat an exclusion', async () => {
      await seed();
      const input = {
        eventActivityId: 3501,
        type: 'SPEED' as never,
        distance: 1000,
      };
      const first = await service.createExclusion(owner, input);
      const second = await service.createExclusion(owner, input);
      expect(second.recordExclusionId).toBe(first.recordExclusionId);
    });

    it("refuses another athlete's activity", async () => {
      await seed();
      await expect(
        service.createExclusion(stranger, { eventActivityId: 3501 }),
      ).rejects.toThrow('Not allowed');
      const { recordExclusionId } = await service.createExclusion(owner, {
        eventActivityId: 3501,
      });
      await expect(
        service.deleteExclusion(stranger, recordExclusionId),
      ).rejects.toThrow('Not allowed');
    });

    it('reads the years and podium, without what is excluded', async () => {
      await seed();
      const kilometre = async () => {
        const history = await service.getHistory(athlete, { sport: 'RUNNING' });
        const atKilometre = (r: { type: string; distance: number | null }) =>
          r.type === 'SPEED' && r.distance === 1000;
        return {
          years: history.years
            .filter(atKilometre)
            .map((r) => [r.year, r.value]),
          podium: history.podium.filter(atKilometre).map((r) => r.value),
        };
      };

      expect(await kilometre()).toEqual({
        years: [
          [2025, 240],
          [2026, 100],
        ],
        podium: [100, 240],
      });

      await service.createExclusion(owner, { eventActivityId: 3501 });
      expect(await kilometre()).toEqual({
        years: [[2025, 240]],
        podium: [240],
      });
    });

    it('lists every effort, the excluded ones marked', async () => {
      await seed();
      const { recordExclusionId } = await service.createExclusion(owner, {
        eventActivityId: 3501,
        type: 'SPEED' as never,
      });
      const efforts = await service.getEfforts(athlete, {
        sport: 'RUNNING' as never,
        type: 'SPEED' as never,
        distance: 1000,
      });
      expect(efforts.map((e) => [e.value, e.exclusionId])).toEqual([
        [100, recordExclusionId],
        [240, null],
      ]);
    });
  });
});
