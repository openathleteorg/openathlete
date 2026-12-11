import { Logger } from '@nestjs/common';

import { MissingAthleteTargetsException } from 'src/modules/core/helpers/athlete-targets';

import { ClubSessionService } from './club-session.service';

const CLUB = 7;
const ANNA = 2;
const BEN = 3;
const COACH = 1;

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

function fakePrisma() {
  const zones = [
    zone(101, 1, 'Threshold'),
    zone(201, ANNA, 'Threshold'),
    zone(301, BEN, 'Easy'),
  ];
  return {
    clubMember: {
      findUnique: jest.fn(async () => ({ role: 'OWNER' })),
      findFirst: jest
        .fn()
        .mockResolvedValue({ userId: COACH, user: { language: 'FR' } }),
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
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      createManyAndReturn: jest
        .fn()
        .mockResolvedValue([{ clubSessionTargetNoticeId: 42, athleteId: BEN }]),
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

const fakePush = () => ({
  isConfigured: jest.fn(() => true),
  sendPushNotification: jest.fn(async () => true),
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

    it('tells the coach in their language, naming who was skipped', async () => {
      const prisma = fakePrisma();
      const push = fakePush();
      const clubSessions = service(prisma, push);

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
    });

    it('skips notice bookkeeping without Firebase', async () => {
      const prisma = fakePrisma();
      const push = fakePush();
      push.isConfigured.mockReturnValue(false);

      await service(prisma, push).materializeAll();

      expect(prisma.clubSessionTargetNotice.findMany).not.toHaveBeenCalled();
      expect(
        prisma.clubSessionTargetNotice.createManyAndReturn,
      ).not.toHaveBeenCalled();
      expect(push.sendPushNotification).not.toHaveBeenCalled();
    });

    it('releases the claim when the coach lookup throws', async () => {
      const prisma = fakePrisma();
      prisma.clubMember.findFirst.mockRejectedValueOnce(
        new Error('lookup failed'),
      );

      await service(prisma, fakePush()).materializeAll();

      expect(prisma.clubSessionTargetNotice.deleteMany).toHaveBeenCalledWith({
        where: { clubSessionTargetNoticeId: { in: [42] } },
      });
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
