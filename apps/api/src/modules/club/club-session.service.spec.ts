import { Logger } from '@nestjs/common';

import { MissingAthleteTargetsException } from 'src/modules/core/helpers/athlete-targets';

import { ClubSessionService } from './club-session.service';

const CLUB = 7;
const ANNA = 2;
const BEN = 3;
const COACH = 1;
const OWNER = 4;

const steps = [
  {
    targets: [
      {
        targetType: 'ZONE',
        targetValue: 101,
        zoneReference: { type: 'HEARTRATE', name: 'Threshold' },
      },
    ],
  },
];

// Their imports reach ESM-only packages Jest cannot load
jest.mock('src/modules/core/services/event.service', () => ({
  EventService: class {},
}));
jest.mock('src/modules/core/services/event-bulk.service', () => ({
  EventBulkService: class {},
}));
jest.mock('src/modules/core/services/event-copy', () => ({
  ...jest.requireActual('src/modules/core/services/event-copy'),
  stepsOf: jest.fn(() => steps),
  copyTo: jest.fn((_source: unknown, target: object) => ({ target })),
}));

const zone = (trainingZoneId: number, athleteId: number, name: string) => ({
  trainingZoneId,
  athleteId,
  name,
  type: 'HEARTRATE',
  index: 1,
  values: [{ sports: [] }],
});

const today = new Date().toISOString().slice(0, 10);
const templateEvent = { training: { sport: 'RUNNING' } };

type Notice = {
  clubSessionTargetNoticeId: number;
  clubSessionId: number;
  athleteId: number;
  stateKey: string;
};

function fakePrisma() {
  const notices: Notice[] = [];
  let nextNoticeId = 1;
  const zones = [
    zone(101, 1, 'Threshold'),
    zone(201, ANNA, 'Threshold'),
    zone(301, BEN, 'Easy'),
  ];
  return {
    clubMember: {
      findUnique: jest.fn(async () => ({ role: 'OWNER' })),
      findFirst: jest.fn(
        async ({ where }: { where: { userId?: number; role: unknown } }) =>
          where.userId === COACH
            ? { userId: COACH, user: { language: 'FR' } }
            : { userId: OWNER, user: { language: 'DE' } },
      ),
      findMany: jest.fn(async () =>
        [ANNA, BEN].map((athleteId) => ({
          userId: athleteId * 10,
          user: { language: 'EN', athlete: { athleteId } },
        })),
      ),
    },
    eventTemplate: {
      findFirst: jest.fn(async () => ({ eventTemplateId: 5 })),
      findUnique: jest.fn(async () => ({ event: templateEvent })),
    },
    clubSession: {
      create: jest.fn(),
      update: jest.fn(),
      findFirst: jest.fn(async () => ({ clubSessionId: 9 })),
      findMany: jest.fn(async () => [{ clubSessionId: 9 }]),
      findUnique: jest.fn(async () => ({
        clubSessionId: 9,
        clubId: CLUB,
        groupId: null,
        createdById: COACH,
        title: 'Track',
        notes: null,
        firstDate: new Date(`${today}T00:00:00Z`),
        weekly: false,
        untilDate: null,
        canceledDates: [],
        startTime: '23:59',
        durationMinutes: 60,
        timeZone: 'UTC',
        club: { name: 'Club' },
        template: { event: templateEvent },
      })),
    },
    event: {
      findMany: jest.fn(async () => []),
      create: jest.fn(async () => ({ eventId: 1 })),
    },
    trainingZone: {
      findMany: jest.fn(
        async ({
          where,
        }: {
          where: {
            athleteId?: { in: number[] };
            trainingZoneId?: { in: number[] };
          };
        }) =>
          zones.filter(
            (z) =>
              (!where.trainingZoneId ||
                where.trainingZoneId.in.includes(z.trainingZoneId)) &&
              (!where.athleteId || where.athleteId.in.includes(z.athleteId)),
          ),
      ),
    },
    athleteMetric: { findMany: jest.fn(async () => []) },
    clubSessionTargetNotice: {
      rows: notices,
      findMany: jest.fn(
        async ({ where }: { where: { clubSessionId: number } }) =>
          notices.filter((n) => n.clubSessionId === where.clubSessionId),
      ),
      deleteMany: jest.fn(
        async ({
          where,
        }: {
          where: { clubSessionTargetNoticeId: { in: number[] } };
        }) => {
          const ids = where.clubSessionTargetNoticeId.in;
          for (let i = notices.length - 1; i >= 0; i--) {
            if (ids.includes(notices[i].clubSessionTargetNoticeId)) {
              notices.splice(i, 1);
            }
          }
          return { count: ids.length };
        },
      ),
      createManyAndReturn: jest.fn(
        async ({
          data,
        }: {
          data: Omit<Notice, 'clubSessionTargetNoticeId'>[];
        }) =>
          data.flatMap((row) => {
            const duplicate = notices.some(
              (n) =>
                n.clubSessionId === row.clubSessionId &&
                n.athleteId === row.athleteId &&
                n.stateKey === row.stateKey,
            );
            if (duplicate) return [];
            const created = {
              ...row,
              clubSessionTargetNoticeId: nextNoticeId++,
            };
            notices.push(created);
            return [created];
          }),
      ),
    },
    athlete: {
      findMany: jest.fn(async () => [
        { athleteId: BEN, user: { firstName: 'Ben', lastName: 'B' } },
      ]),
    },
  };
}

const service = (
  prisma: ReturnType<typeof fakePrisma>,
  push?: { sendPushNotification: jest.Mock },
) =>
  new ClubSessionService(
    prisma as never,
    {} as never,
    {
      removeEvent: jest.fn(),
      computeAndApplyPlannedTrainingLoad: jest.fn(),
    } as never,
    { reload: jest.fn(async () => []), afterChange: jest.fn() } as never,
    push as never,
  );

const fakePush = (sent = true) => ({
  sendPushNotification: jest.fn(async () => sent),
});

const dto = {
  title: 'Track',
  templateId: 5,
  firstDate: today,
  weekly: true,
  startTime: '18:00',
  durationMinutes: 60,
  timeZone: 'UTC',
};
const coach = { userId: 1 } as never;

describe('ClubSessionService', () => {
  it('refuses a session some member lacks a zone for, writing nothing', async () => {
    const prisma = fakePrisma();

    const refusal = await service(prisma)
      .create(coach, CLUB, dto as never)
      .catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(MissingAthleteTargetsException);
    expect((refusal as MissingAthleteTargetsException).athletes).toEqual([
      {
        athleteId: BEN,
        firstName: 'Ben',
        lastName: 'B',
        missing: [{ kind: 'zone', zoneType: 'HEARTRATE', name: 'Threshold' }],
      },
    ]);
    expect(prisma.clubSession.create).not.toHaveBeenCalled();
    expect(prisma.event.create).not.toHaveBeenCalled();
  });

  it('refuses the same on update, when the workout changes', async () => {
    const prisma = fakePrisma();
    prisma.clubSession.findFirst.mockResolvedValueOnce({
      clubSessionId: 9,
      templateId: 4,
      groupId: null,
    } as never);

    const refusal = await service(prisma)
      .update(coach, CLUB, 9, dto as never)
      .catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(MissingAthleteTargetsException);
    expect(prisma.clubSession.update).not.toHaveBeenCalled();
  });

  it('lets the coach change the title or time while a member lacks a target', async () => {
    const prisma = fakePrisma();
    prisma.clubSession.findFirst.mockResolvedValueOnce({
      clubSessionId: 9,
      templateId: 5,
      groupId: null,
    } as never);
    // Stops the update once written: what follows is covered elsewhere
    const written = new Error('written');
    prisma.clubSession.update.mockRejectedValueOnce(written);

    const outcome = await service(prisma)
      .update(coach, CLUB, 9, {
        ...dto,
        title: 'Evening track',
        startTime: '19:00',
      } as never)
      .catch((error: unknown) => error);

    expect(outcome).toBe(written);
  });

  it('materializes for the others and logs who it skips, without names', async () => {
    const prisma = fakePrisma();
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    const created = await service(prisma).materialize(9);

    expect(created).toBe(1);
    expect(prisma.event.create).toHaveBeenCalledTimes(1);
    expect(prisma.event.create.mock.calls[0]).toMatchObject([
      { data: { target: { athleteId: ANNA } } },
    ]);
    expect(warn).toHaveBeenCalledWith(
      'Club session 9: athlete 3 skipped, lacks HEARTRATE zone "Threshold"',
    );
    expect(prisma.athlete.findMany).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  describe('telling the coach who the hourly run skips', () => {
    let warn: jest.SpyInstance;
    beforeEach(() => {
      warn = jest
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
    });
    afterEach(() => warn.mockRestore());

    it('tells the coach once, in their language, naming who was skipped', async () => {
      const prisma = fakePrisma();
      const push = fakePush();
      const clubSessions = service(prisma, push);

      await clubSessions.materializeAll();
      await clubSessions.materializeAll();

      expect(push.sendPushNotification).toHaveBeenCalledTimes(1);
      expect(push.sendPushNotification).toHaveBeenCalledWith({
        userId: COACH,
        title: 'Club',
        body: expect.stringMatching(/« Track » .*Ben B/),
        data: {
          type: 'club_session_skipped',
          clubSessionId: '9',
          clubId: String(CLUB),
        },
      });
      expect(prisma.clubSessionTargetNotice.rows).toMatchObject([
        { clubSessionId: 9, athleteId: BEN, stateKey: 'HEARTRATE:threshold' },
      ]);
    });

    it('tells again when what the member lacks changes', async () => {
      const prisma = fakePrisma();
      const push = fakePush();
      prisma.clubSessionTargetNotice.rows.push({
        clubSessionTargetNoticeId: 99,
        clubSessionId: 9,
        athleteId: BEN,
        stateKey: 'FTP',
      });

      await service(prisma, push).materializeAll();

      expect(push.sendPushNotification).toHaveBeenCalledTimes(1);
      expect(prisma.clubSessionTargetNotice.rows).toMatchObject([
        { athleteId: BEN, stateKey: 'HEARTRATE:threshold' },
      ]);
    });

    it('forgets a fixed member, and tells again if they lapse', async () => {
      const prisma = fakePrisma();
      const push = fakePush();
      const clubSessions = service(prisma, push);
      const findZones = prisma.trainingZone.findMany.getMockImplementation()!;

      await clubSessions.materializeAll();
      prisma.trainingZone.findMany.mockImplementation(async (args) =>
        (await findZones(args)).map((z) =>
          z.trainingZoneId === 301 ? { ...z, name: 'Threshold' } : z,
        ),
      );
      await clubSessions.materializeAll();
      expect(prisma.clubSessionTargetNotice.rows).toEqual([]);
      prisma.trainingZone.findMany.mockImplementation(findZones);
      await clubSessions.materializeAll();

      expect(push.sendPushNotification).toHaveBeenCalledTimes(2);
    });

    it('tries again next run when the push does not go out', async () => {
      const prisma = fakePrisma();
      const push = fakePush(false);
      const clubSessions = service(prisma, push);

      await clubSessions.materializeAll();
      expect(prisma.clubSessionTargetNotice.rows).toEqual([]);
      await clubSessions.materializeAll();

      expect(push.sendPushNotification).toHaveBeenCalledTimes(2);
    });

    it('tells the owner when whoever planned it no longer coaches the club', async () => {
      const prisma = fakePrisma();
      const push = fakePush();
      prisma.clubMember.findFirst.mockResolvedValueOnce(null as never);

      await service(prisma, push).materializeAll();

      expect(push.sendPushNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: OWNER,
          body: expect.stringContaining('wurde nicht an Ben B gesendet'),
        }),
      );
    });

    it('stays silent when a coach saves the session', async () => {
      const prisma = fakePrisma();
      const push = fakePush();

      await service(prisma, push).materialize(9);

      expect(push.sendPushNotification).not.toHaveBeenCalled();
      expect(
        prisma.clubSessionTargetNotice.createManyAndReturn,
      ).not.toHaveBeenCalled();
    });
  });
});
