import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  ApiEnvSchemaType,
  MENSTRUAL_FLOW,
  MENSTRUAL_SYMPTOM,
  MENSTRUAL_TRACKING_OFF_ERROR,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { ClubJoinLinkService } from 'src/modules/club/club-join-link.service';
import { ClubService } from 'src/modules/club/club.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { AthleteService } from './athlete.service';
import { MenstrualCycleService } from './menstrual-cycle.service';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

describe('menstrual cycle (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: MenstrualCycleService;
  let athletes: AthleteService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const abilities = new CaslAbilityFactory();
    service = new MenstrualCycleService(prisma, abilities);
    athletes = new AthleteService(
      prisma,
      abilities,
      {} as never,
      {} as never,
      {} as never,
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
    // Only the clock: the database client needs the real timers
    jest.useFakeTimers({
      now: new Date('2026-03-10T12:00:00Z'),
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const signUp = async (name: string, timeZone?: string) => {
    const user = await prisma.user.create({
      data: {
        email: `${name}@example.com`,
        password: 'hash',
        firstName: name,
        lastName: 'Test',
        roles: ['ATHLETE', 'COACH'],
        timeZone,
        athlete: { create: {} },
      },
      select: { userId: true },
    });
    return signIn(user.userId);
  };

  /** The user as a request carries it, with the links of that moment */
  const signIn = async (userId: number) =>
    (await prisma.user.findUniqueOrThrow({
      where: { userId },
      select: {
        userId: true,
        email: true,
        athlete: { select: { athleteId: true } },
        coachAthletes: { select: { athleteId: true } },
      },
    })) satisfies AuthUser as AuthUser & { athlete: { athleteId: number } };

  /** An athlete with the tracking on, one period, one log and a coach */
  const setUp = async () => {
    const ana = await signUp('ana');
    const coach = await signUp('coach');
    await prisma.coachAthlete.create({
      data: { userId: coach.userId, athleteId: ana.athlete.athleteId },
    });
    await service.updateSettings(ana, {
      enabled: true,
      hormonalContraception: true,
    });
    const period = await service.createPeriod(ana, {
      startDate: '2026-03-01',
      endDate: '2026-03-05',
    });
    const log = await service.saveDayLog(ana, {
      date: '2026-03-01',
      flow: MENSTRUAL_FLOW.HEAVY,
      symptoms: [{ symptom: MENSTRUAL_SYMPTOM.CRAMPS, severity: 3 }],
    });
    return {
      ana,
      athleteId: ana.athlete.athleteId,
      coach: await signIn(coach.userId),
      period,
      log,
    };
  };

  const trackingOff = {
    response: { code: MENSTRUAL_TRACKING_OFF_ERROR },
    status: 403,
  };

  describe('turning it on and off', () => {
    it('is off, and takes nothing, until the athlete turns it on', async () => {
      const ana = await signUp('ana');

      expect(await service.getSettings(ana)).toEqual({
        enabled: false,
        hormonalContraception: null,
        aiEnabled: false,
        alertsPaused: false,
        hasData: false,
      });
      await expect(service.getCycle(ana, {})).rejects.toMatchObject(
        trackingOff,
      );
      await expect(
        service.createPeriod(ana, { startDate: '2026-03-01' }),
      ).rejects.toMatchObject(trackingOff);
      await expect(
        service.saveDayLog(ana, {
          date: '2026-03-01',
          flow: MENSTRUAL_FLOW.LIGHT,
          symptoms: [],
        }),
      ).rejects.toMatchObject(trackingOff);
      await expect(
        service.updateSettings(ana, { aiEnabled: true }),
      ).rejects.toMatchObject(trackingOff);
      expect(await prisma.menstrualSettings.count()).toBe(0);
    });

    it('does not let the AI use the data unless asked to', async () => {
      const ana = await signUp('ana');
      expect(
        await service.updateSettings(ana, { enabled: true }),
      ).toMatchObject({ enabled: true, aiEnabled: false });
      expect(
        await service.updateSettings(ana, { aiEnabled: true }),
      ).toMatchObject({ enabled: true, aiEnabled: true });
    });

    it('hides everything when turned off, and has it back when on', async () => {
      const { ana, athleteId, coach, period, log } = await setUp();
      await service.share(ana, coach.userId);
      await service.updateSettings(ana, { enabled: false });

      expect(await service.getSettings(ana)).toMatchObject({
        enabled: false,
        hasData: true,
      });
      await expect(service.getCycle(ana, {})).rejects.toMatchObject(
        trackingOff,
      );
      await expect(
        service.deletePeriod(ana, period.menstrualPeriodId),
      ).rejects.toMatchObject(trackingOff);
      await expect(
        service.getCycle(coach, {}, athleteId),
      ).rejects.toBeInstanceOf(ForbiddenException);

      await service.updateSettings(ana, { enabled: true });
      expect(await service.getCycle(ana, {})).toMatchObject({
        periods: [period],
        dayLogs: [log],
      });
    });

    it('deletes everything on request, even once off', async () => {
      const { ana, coach } = await setUp();
      const other = await signUp('other');
      await service.updateSettings(other, { enabled: true });
      await service.createPeriod(other, { startDate: '2026-03-02' });
      await service.share(ana, coach.userId);
      await service.updateSettings(ana, { enabled: false });

      await service.deleteAll(ana);

      expect(await service.getSettings(ana)).toEqual({
        enabled: false,
        hormonalContraception: null,
        aiEnabled: false,
        alertsPaused: false,
        hasData: false,
      });
      expect(await prisma.menstrualShare.count()).toBe(0);
      expect(await prisma.menstrualDayLog.count()).toBe(0);
      expect(await prisma.menstrualDaySymptom.count()).toBe(0);
      expect((await service.getCycle(other, {})).periods).toHaveLength(1);
    });
  });

  describe('logging', () => {
    it('gives the cycle day and the logs of the range', async () => {
      const { ana, period, log } = await setUp();
      await service.saveDayLog(ana, {
        date: '2026-03-08',
        flow: null,
        symptoms: [{ symptom: MENSTRUAL_SYMPTOM.FATIGUE, severity: 1 }],
      });

      const cycle = await service.getCycle(ana, { to: '2026-03-07' });
      expect(cycle.periods).toEqual([period]);
      expect(cycle.dayLogs).toEqual([log]);
      expect(cycle.summary).toMatchObject({
        cycleDay: 10,
        currentCycleStart: '2026-03-01',
      });
    });

    it("goes by the athlete's day, not the server's", async () => {
      // 12:00 UTC is already the 11th at UTC+14
      const kiri = await signUp('kiri', 'Pacific/Kiritimati');
      const ana = await signUp('ana', 'Europe/Paris');
      for (const user of [kiri, ana]) {
        await service.updateSettings(user, { enabled: true });
      }

      await service.createPeriod(kiri, { startDate: '2026-03-11' });
      expect((await service.getCycle(kiri, {})).summary.cycleDay).toBe(1);
      await expect(
        service.createPeriod(ana, { startDate: '2026-03-11' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.saveDayLog(ana, {
          date: '2026-03-11',
          flow: MENSTRUAL_FLOW.LIGHT,
          symptoms: [],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses periods that overlap or end before they start', async () => {
      const { ana, period } = await setUp();

      for (const dto of [
        { startDate: '2026-03-05' },
        { startDate: '2026-02-27', endDate: '2026-03-01' },
        { startDate: '2026-02-27', endDate: '2026-03-08' },
        { startDate: '2026-03-02', endDate: '2026-03-03' },
      ]) {
        await expect(service.createPeriod(ana, dto)).rejects.toBeInstanceOf(
          ConflictException,
        );
      }
      await expect(
        service.updatePeriod(ana, period.menstrualPeriodId, {
          endDate: '2026-02-20',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      // A mistyped year
      await expect(
        service.createPeriod(ana, {
          startDate: '2025-01-01',
          endDate: '2026-01-04',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      // Its own days do not count against a period
      expect(
        await service.updatePeriod(ana, period.menstrualPeriodId, {
          startDate: '2026-03-02',
          endDate: null,
        }),
      ).toMatchObject({ startDate: '2026-03-02', endDate: null });
    });

    it('logs a double submit once', async () => {
      const ana = await signUp('ana');
      await service.updateSettings(ana, { enabled: true });
      const results = await Promise.allSettled(
        [1, 2].map(() =>
          service.createPeriod(ana, { startDate: '2026-03-01' }),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      expect(results.find((r) => r.status === 'rejected')).toMatchObject({
        reason: expect.any(ConflictException),
      });
    });

    it('keeps one of two overlapping periods logged at once', async () => {
      const ana = await signUp('ana');
      await service.updateSettings(ana, { enabled: true });
      const results = await Promise.allSettled(
        [1, 2, 3, 4].map((day) =>
          service.createPeriod(ana, {
            startDate: `2026-03-0${day}`,
            endDate: '2026-03-06',
          }),
        ),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      for (const result of results) {
        if (result.status === 'rejected')
          expect(result.reason).toBeInstanceOf(ConflictException);
      }
      expect(await prisma.menstrualPeriod.count()).toBe(1);
    });

    it('takes a period without an end to last ten days', async () => {
      const ana = await signUp('ana');
      await service.updateSettings(ana, { enabled: true });
      await service.createPeriod(ana, { startDate: '2026-02-01' });

      await expect(
        service.createPeriod(ana, { startDate: '2026-02-10' }),
      ).rejects.toBeInstanceOf(ConflictException);
      // Logged afterwards, and running into the one above
      await expect(
        service.createPeriod(ana, { startDate: '2026-01-23' }),
      ).rejects.toBeInstanceOf(ConflictException);

      await service.createPeriod(ana, { startDate: '2026-02-11' });
      await service.createPeriod(ana, { startDate: '2026-01-22' });
      expect((await service.getCycle(ana, {})).periods).toHaveLength(3);
    });

    it('leaves nothing behind when all is deleted during a save', async () => {
      for (let round = 0; round < 10; round++) {
        const ana = await signUp(`ana${round}`);
        await service.updateSettings(ana, { enabled: true });
        await Promise.allSettled([
          service.createPeriod(ana, { startDate: '2026-03-01' }),
          service.saveDayLog(ana, {
            date: '2026-03-01',
            flow: MENSTRUAL_FLOW.LIGHT,
            symptoms: [],
          }),
          service.deleteAll(ana),
        ]);
      }
      expect(await prisma.menstrualPeriod.count()).toBe(0);
      expect(await prisma.menstrualDayLog.count()).toBe(0);
    });

    it('replaces the entry of a day', async () => {
      const { ana, log } = await setUp();
      const saved = await service.saveDayLog(ana, {
        date: '2026-03-01',
        flow: MENSTRUAL_FLOW.LIGHT,
        symptoms: [],
      });
      expect(saved).toEqual({
        ...log,
        flow: MENSTRUAL_FLOW.LIGHT,
        symptoms: [],
      });
      expect(await prisma.menstrualDaySymptom.count()).toBe(0);
    });

    it('tells "nothing" from "not recorded"', async () => {
      const { ana } = await setUp();
      const nothing = {
        date: '2026-03-07',
        flow: MENSTRUAL_FLOW.NONE,
        symptoms: [{ symptom: MENSTRUAL_SYMPTOM.CRAMPS, severity: 0 }],
      };
      const flowNotRecorded = {
        date: '2026-03-08',
        flow: null,
        symptoms: [{ symptom: MENSTRUAL_SYMPTOM.FATIGUE, severity: 1 }],
      };
      await service.saveDayLog(ana, nothing);
      await service.saveDayLog(ana, flowNotRecorded);

      const { dayLogs, summary } = await service.getCycle(ana, {
        from: '2026-03-06',
      });
      expect(dayLogs).toEqual([
        { ...nothing, menstrualDayLogId: expect.any(Number) },
        { ...flowNotRecorded, menstrualDayLogId: expect.any(Number) },
      ]);
      // The cycle is read from the periods alone
      expect(summary.cycleDay).toBe(10);
    });

    it('keeps one whole entry when a day is saved twice at once', async () => {
      const { ana } = await setUp();
      const entries = [
        {
          date: '2026-03-08',
          flow: MENSTRUAL_FLOW.NONE,
          symptoms: [
            { symptom: MENSTRUAL_SYMPTOM.CRAMPS, severity: 0 },
            { symptom: MENSTRUAL_SYMPTOM.FATIGUE, severity: 1 },
          ],
        },
        {
          date: '2026-03-08',
          flow: MENSTRUAL_FLOW.SPOTTING,
          symptoms: [{ symptom: MENSTRUAL_SYMPTOM.CRAMPS, severity: 2 }],
        },
      ];
      await Promise.all(entries.map((dto) => service.saveDayLog(ana, dto)));

      const { dayLogs } = await service.getCycle(ana, { from: '2026-03-08' });
      expect(dayLogs).toHaveLength(1);
      const { menstrualDayLogId: _, ...saved } = dayLogs[0];
      expect(entries).toContainEqual(saved);
    });

    it('deletes the symptoms with their day', async () => {
      const { ana, log } = await setUp();
      await service.deleteDayLog(ana, log.menstrualDayLogId);
      expect(await prisma.menstrualDaySymptom.count()).toBe(0);
    });

    it('refuses a severity off the scale in the database too', async () => {
      const { log } = await setUp();
      await expect(
        prisma.menstrualDaySymptom.create({
          data: {
            menstrualDayLogId: log.menstrualDayLogId,
            symptom: MENSTRUAL_SYMPTOM.NAUSEA,
            severity: 4,
          },
        }),
      ).rejects.toThrow('menstrual_day_symptom_severity_check');
    });

    it("never touches another athlete's entries", async () => {
      const { period, log } = await setUp();
      const other = await signUp('other');
      await service.updateSettings(other, { enabled: true });

      await expect(
        service.updatePeriod(other, period.menstrualPeriodId, {
          endDate: null,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.deletePeriod(other, period.menstrualPeriodId),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.deleteDayLog(other, log.menstrualDayLogId),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('sharing with a coach', () => {
    it('shows a coach nothing until the athlete shares with them', async () => {
      const { ana, athleteId, coach, period, log } = await setUp();
      const second = await signUp('second');
      await prisma.coachAthlete.create({
        data: { userId: second.userId, athleteId },
      });
      const secondCoach = await signIn(second.userId);

      await expect(
        service.getCycle(coach, {}, athleteId),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(await service.share(ana, coach.userId)).toEqual([
        {
          coachUserId: coach.userId,
          firstName: 'coach',
          lastName: 'Test',
          grantedAt: expect.any(Date),
        },
      ]);
      const seen = await service.getCycle(coach, {}, athleteId);
      expect(seen).toMatchObject({ periods: [period], dayLogs: [log] });
      // Contraception and paused alerts stay the athlete's
      expect(Object.keys(seen).sort()).toEqual([
        'dayLogs',
        'periods',
        'summary',
      ]);
      // Per coach: the other one still sees nothing
      await expect(
        service.getCycle(secondCoach, {}, athleteId),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(await service.unshare(ana, coach.userId)).toEqual([]);
      await expect(
        service.getCycle(coach, {}, athleteId),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('tells a coach the same thing whatever the reason', async () => {
      const { ana, athleteId, coach } = await setUp();
      const answer = () =>
        service.getCycle(coach, {}, athleteId).then(
          () => null,
          (error: ForbiddenException) => error.getResponse(),
        );

      const notShared = await answer();
      await service.share(ana, coach.userId);
      await service.updateSettings(ana, { enabled: false });
      const turnedOff = await answer();
      await service.deleteAll(ana);
      const neverUsed = await answer();

      expect(notShared).not.toBeNull();
      expect(turnedOff).toEqual(notShared);
      expect(neverUsed).toEqual(notShared);
    });

    it('is only for the coaches of the athlete', async () => {
      const { ana } = await setUp();
      const stranger = await signUp('stranger');
      await expect(service.share(ana, stranger.userId)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(await prisma.menstrualShare.count()).toBe(0);
    });

    it('gives nothing through a share without the coaching', async () => {
      const { athleteId } = await setUp();
      const former = await signUp('former');
      await prisma.menstrualShare.create({
        data: { athleteId, coachUserId: former.userId },
      });
      await expect(
        service.getCycle(former, {}, athleteId),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it.each(['athlete', 'coach'] as const)(
      'ends when the %s ends the coaching, for good',
      async (who) => {
        const { ana, athleteId, coach } = await setUp();
        await service.share(ana, coach.userId);

        if (who === 'athlete') {
          await athletes.removeCoach(ana.userId, coach.userId);
        } else {
          await athletes.removeAthlete(coach.userId, athleteId);
        }
        expect(await prisma.menstrualShare.count()).toBe(0);

        // Coaching again starts from nothing
        await prisma.coachAthlete.create({
          data: { userId: coach.userId, athleteId },
        });
        await expect(
          service.getCycle(await signIn(coach.userId), {}, athleteId),
        ).rejects.toBeInstanceOf(ForbiddenException);
      },
    );

    it('ends when the athlete leaves the club of the coach', async () => {
      const owner = await signUp('owner');
      const ana = await signUp('ana');
      const clubs = new ClubService(prisma);
      const joinLinks = new ClubJoinLinkService(
        prisma,
        { get: () => 'http://localhost' } as unknown as ConfigService<
          ApiEnvSchemaType,
          true
        >,
        new FeatureAccessService(
          {} as never,
          { billingEnabled: false } as never,
          prisma,
          { get: () => undefined } as never,
        ),
      );
      const { clubId } = await clubs.create(owner.userId, { name: 'Club' });
      const { athlete } = await joinLinks.getLinks(owner.userId, clubId);
      await joinLinks.accept(ana.userId, athlete.token);
      await service.updateSettings(ana, { enabled: true });
      await service.share(ana, owner.userId);

      await clubs.removeMember(ana.userId, clubId, ana.userId);

      expect(await prisma.menstrualShare.count()).toBe(0);
    });
  });
});
