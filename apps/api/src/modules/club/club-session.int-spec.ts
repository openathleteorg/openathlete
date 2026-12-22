import { EventEmitter2 } from '@nestjs/event-emitter';

import { ClubRole } from '@openathlete/database';

import { addDaysToDateKey, formatZoned } from 'src/common/utils/time-zone';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { MissingAthleteTargetsException } from 'src/modules/core/helpers/athlete-targets';
import { EventBulkService } from 'src/modules/core/services/event-bulk.service';
import { EventService } from 'src/modules/core/services/event.service';
import { PushNotificationService } from 'src/modules/notification';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { ClubSessionService, occurrenceDays } from './club-session.service';
import { ClubService } from './club.service';

// An ESM package Jest cannot load, pulled in by the FIT import; unused here
jest.mock('@garmin/fitsdk', () => ({}));

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const TZ = 'Europe/Paris';
const today = () => formatZoned(new Date(), TZ).slice(0, 10);

describe('club sessions (PostgreSQL)', () => {
  let prisma: PrismaService;
  let sessions: ClubSessionService;
  let clubs: ClubService;
  const sendPushNotification = jest.fn().mockResolvedValue(true);

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const abilities = new CaslAbilityFactory();
    const events = new EventService(
      prisma,
      abilities,
      new EventEmitter2(),
      {} as never,
      {} as never,
      { deleteExportsForWorkout: jest.fn() } as never,
      { getParameters: jest.fn().mockResolvedValue(null) } as never,
      {} as never,
    );
    sessions = new ClubSessionService(
      prisma,
      abilities,
      events,
      new EventBulkService(prisma, abilities, events),
      {
        sendPushNotification,
        isConfigured: () => true,
      } as unknown as PushNotificationService,
    );
    clubs = new ClubService(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    sendPushNotification.mockClear();
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
  });

  const person = async (name: string) => {
    const user = await prisma.user.create({
      data: {
        email: `${name}@example.com`,
        password: 'hash',
        firstName: name,
        lastName: 'Test',
        athlete: { create: {} },
      },
      select: { userId: true, athlete: { select: { athleteId: true } } },
    });
    return {
      userId: user.userId,
      athleteId: user.athlete!.athleteId,
      // As the API builds it: with their athlete profile
      session: {
        userId: user.userId,
        athlete: { athleteId: user.athlete!.athleteId },
        coachAthletes: [],
      } as unknown as AuthUser,
    };
  };

  /** A club whose Track group holds Ana; Ben is in the club, not the group */
  const setUp = async () => {
    const coach = await person('coach');
    const [ana, ben] = await Promise.all(['ana', 'ben'].map(person));
    const { clubId } = await clubs.create(coach.userId, { name: 'Club' });
    await prisma.clubMember.createMany({
      data: [ana, ben].map(({ userId }) => ({
        clubId,
        userId,
        role: ClubRole.ATHLETE,
      })),
    });
    const track = await prisma.athleteGroup.create({
      data: {
        name: 'Track',
        clubId,
        members: { create: { athleteId: ana.athleteId } },
      },
    });
    return { clubId, coach, ana, ben, groupId: track.athleteGroupId };
  };

  const eventsOf = (athleteId: number) =>
    prisma.event.findMany({
      where: { athleteId },
      orderBy: { startDate: 'asc' },
      select: {
        eventId: true,
        name: true,
        startDate: true,
        clubSessionId: true,
      },
    });

  const heartRateZone = (athleteId: number, name: string) =>
    prisma.trainingZone.create({
      data: {
        athleteId,
        name,
        description: '',
        index: 2,
        type: 'HEARTRATE',
        color: '#000000',
        values: { create: { min: 150, max: 165 } },
      },
      select: { trainingZoneId: true },
    });

  /** A club template: 20' in the coach's heart rate zone named Tempo */
  const tempoTemplate = async (
    clubId: number,
    coach: { userId: number; athleteId: number },
  ) => {
    const coachTempo = await prisma.trainingZone.create({
      data: {
        name: 'Tempo',
        description: '',
        index: 2,
        type: 'HEARTRATE',
        color: '#000000',
        athleteId: coach.athleteId,
        values: { create: { min: 160, max: 175 } },
      },
      select: { trainingZoneId: true },
    });
    return prisma.eventTemplate.create({
      data: {
        user: { connect: { userId: coach.userId } },
        club: { connect: { clubId } },
        event: {
          create: {
            name: 'Tempo',
            type: 'TRAINING',
            startDate: new Date('2026-01-01T07:00:00Z'),
            endDate: new Date('2026-01-01T08:00:00Z'),
            training: {
              create: {
                sport: 'RUNNING',
                description: '',
                workout: {
                  create: {
                    steps: {
                      create: {
                        orderIndex: 0,
                        stepType: 'STEADY',
                        durationType: 'TIME',
                        durationValue: 1200,
                        targets: {
                          create: {
                            targetType: 'ZONE',
                            targetValue: coachTempo.trainingZoneId,
                            zoneReference: { type: 'HEARTRATE', name: 'Tempo' },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      select: { eventTemplateId: true },
    });
  };

  const tempoSession = (groupId: number, templateId: number) => ({
    title: 'Tempo Tuesday',
    groupId,
    templateId,
    firstDate: today(),
    startTime: '19:00',
    durationMinutes: 60,
    weekly: false,
    timeZone: TZ,
  });

  it('refuses a template a member lacks the zone for, writing nothing', async () => {
    const { clubId, coach, ana, groupId } = await setUp();
    const { eventTemplateId } = await tempoTemplate(clubId, coach);
    await heartRateZone(ana.athleteId, 'Threshold');

    const created = sessions.create(
      coach.session,
      clubId,
      tempoSession(groupId, eventTemplateId),
    );

    await expect(created).rejects.toBeInstanceOf(
      MissingAthleteTargetsException,
    );
    await expect(created).rejects.toMatchObject({
      athletes: [
        {
          athleteId: ana.athleteId,
          missing: [{ kind: 'zone', zoneType: 'HEARTRATE', name: 'Tempo' }],
        },
      ],
    });
    expect(await prisma.clubSession.count()).toBe(0);
    expect(await eventsOf(ana.athleteId)).toEqual([]);
  });

  it("puts each member's zone of the template's name in their session", async () => {
    const { clubId, coach, ana, groupId } = await setUp();
    const { eventTemplateId } = await tempoTemplate(clubId, coach);
    const anaTempo = await heartRateZone(ana.athleteId, 'tempo ');

    await sessions.create(
      coach.session,
      clubId,
      tempoSession(groupId, eventTemplateId),
    );

    const target = await prisma.workoutStepTarget.findFirstOrThrow({
      where: {
        step: {
          workout: { eventTraining: { event: { athleteId: ana.athleteId } } },
        },
      },
    });
    expect(target).toMatchObject({
      targetType: 'ZONE',
      targetValue: anaTempo.trainingZoneId,
      zoneReference: { type: 'HEARTRATE', name: 'tempo' },
    });
  });

  it('keeps the sessions of a member who lost the zone when the coach changes the title or time', async () => {
    const { clubId, coach, ana, groupId } = await setUp();
    const { eventTemplateId } = await tempoTemplate(clubId, coach);
    const anaTempo = await heartRateZone(ana.athleteId, 'Tempo');
    const dto = { ...tempoSession(groupId, eventTemplateId), weekly: true };
    const { clubSessionId } = await sessions.create(coach.session, clubId, dto);
    await prisma.trainingZone.update({
      where: { trainingZoneId: anaTempo.trainingZoneId },
      data: { name: 'Threshold' },
    });

    await sessions.update(coach.session, clubId, clubSessionId, {
      ...dto,
      title: 'Tempo Thursday',
      startTime: '18:00',
    });

    const anas = await eventsOf(ana.athleteId);
    expect(anas).toHaveLength(5);
    expect(anas.every((e) => e.name === 'Tempo Thursday')).toBe(true);
    expect(anas.map((e) => formatZoned(e.startDate, TZ).slice(11, 16))).toEqual(
      Array(5).fill('18:00'),
    );
    expect(sendPushNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: ana.userId }),
    );
  });

  describe('telling the coach who the hourly run skips', () => {
    /** Ben joins the Track group without the template's Tempo zone */
    const benLacksTempo = async () => {
      const { clubId, coach, ana, ben, groupId } = await setUp();
      const { eventTemplateId } = await tempoTemplate(clubId, coach);
      await heartRateZone(ana.athleteId, 'Tempo');
      const { clubSessionId } = await sessions.create(coach.session, clubId, {
        ...tempoSession(groupId, eventTemplateId),
        weekly: true,
      });
      await prisma.athleteGroupMember.create({
        data: { athleteGroupId: groupId, athleteId: ben.athleteId },
      });
      sendPushNotification.mockClear();
      return { clubId, coach, ben, clubSessionId };
    };
    const skipNotices = () =>
      sendPushNotification.mock.calls.filter(
        ([params]) => params.data?.type === 'club_session_skipped',
      );

    it('tells the coach once across runs, and remembers it once', async () => {
      const { clubId, coach, ben, clubSessionId } = await benLacksTempo();

      await sessions.materializeAll();
      await sessions.materializeAll();

      expect(skipNotices()).toEqual([
        [
          {
            userId: coach.userId,
            title: 'Club',
            body: expect.stringContaining('ben Test'),
            data: { type: 'club_session_skipped', clubId: String(clubId) },
          },
        ],
      ]);
      expect(await eventsOf(ben.athleteId)).toEqual([]);
      const notice = await prisma.clubSessionTargetNotice.findFirstOrThrow();
      expect(notice).toMatchObject({
        clubSessionId,
        athleteId: ben.athleteId,
        stateKey: 'HEARTRATE:tempo',
      });
      await expect(
        prisma.clubSessionTargetNotice.create({
          data: {
            clubSessionId,
            athleteId: ben.athleteId,
            stateKey: notice.stateKey,
          },
        }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('tells again when what the member lacks changes', async () => {
      await benLacksTempo();
      await sessions.materializeAll();
      await prisma.workoutStepTarget.updateMany({
        where: {
          step: { workout: { eventTraining: { event: { athleteId: null } } } },
        },
        data: { zoneReference: { type: 'HEARTRATE', name: 'Threshold' } },
      });

      await sessions.materializeAll();

      expect(skipNotices()).toHaveLength(2);
      expect(
        await prisma.clubSessionTargetNotice.findMany({
          select: { stateKey: true },
        }),
      ).toEqual([{ stateKey: 'HEARTRATE:threshold' }]);
    });

    it('tells the owner when the planner is now an athlete', async () => {
      const { clubId, coach } = await benLacksTempo();
      const owner = await person('owner');
      await prisma.clubMember.updateMany({
        where: { clubId, userId: coach.userId },
        data: { role: ClubRole.ATHLETE },
      });
      await prisma.clubMember.create({
        data: { clubId, userId: owner.userId, role: ClubRole.OWNER },
      });

      await sessions.materializeAll();

      expect(skipNotices().map(([push]) => push.userId)).toEqual([
        owner.userId,
      ]);
    });

    it('tells again after a member fixes then loses the same zone', async () => {
      const { ben } = await benLacksTempo();
      await sessions.materializeAll();
      const zone = await heartRateZone(ben.athleteId, 'Tempo');
      await sessions.materializeAll();
      expect(await prisma.clubSessionTargetNotice.count()).toBe(0);
      await prisma.trainingZone.update({
        where: { trainingZoneId: zone.trainingZoneId },
        data: { name: 'Threshold' },
      });
      const [copy] = await eventsOf(ben.athleteId);
      await prisma.event.update({
        where: { eventId: copy.eventId },
        data: { clubSessionId: null },
      });

      await sessions.materializeAll();

      expect(skipNotices()).toHaveLength(2);
    });

    it('tells the coach once for every session a run skips', async () => {
      const { coach, clubSessionId } = await benLacksTempo();
      // Saving through the service would refuse it, as Ben lacks the zone
      const {
        clubSessionId: _id,
        createdAt: _createdAt,
        updatedAt: _updatedAt,
        ...first
      } = await prisma.clubSession.findUniqueOrThrow({
        where: { clubSessionId },
      });
      await prisma.clubSession.create({ data: { ...first, title: 'Hills' } });

      await sessions.materializeAll();

      expect(skipNotices()).toEqual([
        [
          expect.objectContaining({
            userId: coach.userId,
            body: expect.stringMatching(/^2 .*ben Test/),
          }),
        ],
      ]);
      expect(await prisma.clubSessionTargetNotice.count()).toBe(2);
    });

    it('does not try every hour a coach the push cannot reach', async () => {
      await benLacksTempo();
      sendPushNotification.mockResolvedValueOnce(false);

      await sessions.materializeAll();
      await sessions.materializeAll();

      expect(skipNotices()).toHaveLength(1);
      expect(await prisma.clubSessionTargetNotice.count()).toBe(1);
    });
  });

  it('falls weekly from its first day, without called-off days', () => {
    expect(
      occurrenceDays(
        {
          firstDate: new Date('2026-11-03T00:00:00Z'),
          weekly: true,
          untilDate: new Date('2026-11-24T00:00:00Z'),
          canceledDates: [new Date('2026-11-10T00:00:00Z')],
        },
        '2026-11-05',
        '2026-12-31',
      ),
    ).toEqual(['2026-11-17', '2026-11-24']);
  });

  it("puts a weekly session in its group's calendars, four weeks ahead, at the club's time", async () => {
    const { clubId, coach, ana, ben, groupId } = await setUp();
    const created = await sessions.create(coach.session, clubId, {
      title: 'Track Tuesday',
      location: 'Stadium',
      groupId,
      firstDate: today(),
      startTime: '19:00',
      durationMinutes: 90,
      weekly: true,
      timeZone: TZ,
    });

    const anas = await eventsOf(ana.athleteId);
    expect(anas).toHaveLength(5); // today, then 4 weeks
    expect(formatZoned(anas[0].startDate, TZ).slice(11, 16)).toBe('19:00');
    expect(anas.every((e) => e.clubSessionId === created.clubSessionId)).toBe(
      true,
    );
    expect(await eventsOf(ben.athleteId)).toEqual([]);
    expect(created.upcoming[0]).toMatchObject({ invited: 1, going: 0 });

    // Running it again changes nothing
    expect(await sessions.materialize(created.clubSessionId)).toBe(0);
  });

  it('follows the group: a newcomer gets it, a leaver loses what is to come', async () => {
    const { clubId, coach, ana, ben, groupId } = await setUp();
    const { clubSessionId } = await sessions.create(coach.session, clubId, {
      title: 'Track',
      groupId,
      firstDate: today(),
      startTime: '19:00',
      durationMinutes: 60,
      weekly: true,
      timeZone: TZ,
    });
    await prisma.athleteGroupMember.create({
      data: { athleteGroupId: groupId, athleteId: ben.athleteId },
    });
    await prisma.athleteGroupMember.delete({
      where: {
        athleteGroupId_athleteId: {
          athleteGroupId: groupId,
          athleteId: ana.athleteId,
        },
      },
    });

    await sessions.materializeAll();
    expect(await eventsOf(ben.athleteId)).toHaveLength(5);
    expect(await eventsOf(ana.athleteId)).toEqual([]);
    expect(clubSessionId).toBeGreaterThan(0);
  });

  it('calls an occurrence off, and tells the athletes who had it', async () => {
    const { clubId, coach, ana, groupId } = await setUp();
    const { clubSessionId } = await sessions.create(coach.session, clubId, {
      title: 'Track',
      groupId,
      firstDate: today(),
      startTime: '19:00',
      durationMinutes: 60,
      weekly: true,
      timeZone: TZ,
    });
    const nextWeek = addDaysToDateKey(today(), 7);

    const after = await sessions.cancelOccurrence(
      coach.session,
      clubId,
      clubSessionId,
      nextWeek,
    );
    expect(after.upcoming.map((o) => o.date)).not.toContain(nextWeek);
    const days = (await eventsOf(ana.athleteId)).map((e) =>
      formatZoned(e.startDate, TZ).slice(0, 10),
    );
    expect(days).not.toContain(nextWeek);
    expect(days).toHaveLength(4);
    expect(sendPushNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: ana.userId }),
    );
    // Not brought back by the next run
    await sessions.materialize(clubSessionId);
    expect(await eventsOf(ana.athleteId)).toHaveLength(4);
  });

  it('takes the dates to come out of the calendars when the club goes', async () => {
    const { clubId, coach, ana, groupId } = await setUp();
    const { clubSessionId } = await sessions.create(coach.session, clubId, {
      title: 'Track',
      groupId,
      firstDate: addDaysToDateKey(today(), -14),
      startTime: '19:00',
      durationMinutes: 60,
      weekly: true,
      timeZone: TZ,
    });
    // A date already past stays in the history
    const past = await prisma.event.create({
      data: {
        athleteId: ana.athleteId,
        type: 'NOTE',
        name: 'Track',
        startDate: new Date(Date.now() - 7 * 86_400_000),
        endDate: new Date(Date.now() - 7 * 86_400_000 + 3_600_000),
        clubSessionId,
        note: { create: { description: '' } },
      },
    });
    expect((await eventsOf(ana.athleteId)).length).toBeGreaterThan(1);

    await sessions.stopAll(clubId);
    await clubs.delete(coach.userId, clubId);
    expect((await eventsOf(ana.athleteId)).map((e) => e.eventId)).toEqual([
      past.eventId,
    ]);
    expect(sendPushNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: ana.userId }),
    );
  });

  it('counts who comes, from the answers in their calendars', async () => {
    const { clubId, coach, ana, groupId } = await setUp();
    const { clubSessionId } = await sessions.create(coach.session, clubId, {
      title: 'Long run',
      location: 'Park gate',
      groupId,
      firstDate: today(),
      startTime: '09:00',
      durationMinutes: 120,
      weekly: false,
      timeZone: TZ,
    });
    const [event] = await eventsOf(ana.athleteId);

    const answered = await sessions.answer(ana.session, event.eventId, true);
    expect(answered).toMatchObject({
      clubName: 'Club',
      location: 'Park gate',
      going: true,
    });
    const [listed] = await sessions.list(coach.session, clubId);
    expect(listed.clubSessionId).toBe(clubSessionId);
    expect(listed.upcoming).toEqual([
      { date: today(), invited: 1, going: 1, notGoing: 0 },
    ]);
  });
});
