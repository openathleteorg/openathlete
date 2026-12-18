import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  COACH_ATHLETE_ID,
  COACH_USER_ID,
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { CustomMetricService } from 'src/modules/monitoring/services/custom-metric.service';
import { MonitoringEpisodeService } from 'src/modules/monitoring/services/monitoring-episode.service';
import { MonitoringService } from 'src/modules/monitoring/services/monitoring.service';
import { PushNotificationService } from 'src/modules/notification/services/push-notification.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { CoachService } from './coach.service';
import { ConnectNudgeService } from './connect-nudge.service';
import { TrainingLoadService } from './training-load.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const DAY_MS = 24 * 60 * 60 * 1000;

describe('coach dashboard (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: CoachService;
  // The fixture's coach, who coaches athlete 2001 (user 1001)
  const coach = {
    userId: COACH_USER_ID,
    email: 'coach@example.com',
    athlete: { athleteId: COACH_ATHLETE_ID },
    coachAthletes: [{ userId: COACH_USER_ID, athleteId: DELETED_ATHLETE_ID }],
  } as unknown as AuthUser;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const abilities = new CaslAbilityFactory();
    service = new CoachService(
      prisma,
      new TrainingLoadService(prisma, abilities),
      new MonitoringService(
        prisma,
        new CustomMetricService(prisma, {} as FeatureAccessService),
      ),
      new MonitoringEpisodeService(prisma, {
        sendPushNotification: () => Promise.resolve(true),
      } as unknown as PushNotificationService),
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

  const row = async () => {
    const { athletes } = await service.getCoachDashboard(coach);
    return athletes.find((a) => a.athleteId === DELETED_ATHLETE_ID)!;
  };

  it('flags pain, inactivity and unread messages', async () => {
    // The fixture's run is from January; its knee pain is not resolved
    await prisma.message.create({
      data: {
        messageThreadId: 3802,
        senderId: DELETED_USER_ID,
        content: 'My knee hurts again',
      },
    });

    const athlete = await row();
    expect(athlete.alerts.map((alert) => alert.type)).toEqual([
      'pain',
      'inactive',
    ]);
    expect(athlete.alerts[0]).toMatchObject({ location: 'knee' });
    // The fixture's earlier athlete message is read, this one is not
    expect(athlete.unreadMessages).toBe(1);
    // The last activity ever, outside the default four weeks
    expect(athlete.lastActivityAt?.slice(0, 10)).toBe('2026-01-06');
  });

  it('reads the form of an athlete whose load rises', async () => {
    await prisma.athleteInjury.updateMany({ data: { status: 'RESOLVED' } });
    const now = Date.now();
    // Four quiet weeks, then three hard days this week
    const sessions = [
      ...[34, 31, 27, 24, 20, 17, 13, 10].map((daysAgo) => ({
        daysAgo,
        load: 120,
      })),
      ...[5, 3, 1].map((daysAgo) => ({ daysAgo, load: 450 })),
    ];
    for (const [index, { daysAgo, load }] of sessions.entries()) {
      const start = new Date(now - daysAgo * DAY_MS);
      const event = await prisma.event.create({
        data: {
          name: `Run ${index}`,
          type: 'ACTIVITY',
          startDate: start,
          endDate: new Date(start.getTime() + 3600_000),
          athleteId: DELETED_ATHLETE_ID,
          activity: {
            create: {
              sport: 'RUNNING',
              distance: 10000,
              elevationGain: 0,
              movingTime: 3600,
              averageSpeed: 2.8,
              maxSpeed: 4,
              externalId: `load-${index}`,
            },
          },
        },
        include: { activity: true },
      });
      await prisma.trainingLoadEntry.create({
        data: {
          date: start,
          value: load,
          calculationId: 3701,
          activityId: event.activity!.eventActivityId,
        },
      });
    }

    const athlete = await row();
    expect(athlete.form).not.toBeNull();
    expect(athlete.form!.atl).toBeGreaterThan(athlete.form!.ctl);
    expect(athlete.alerts).toEqual([]);
  });

  it('tells an athlete without a watch apart, and reminds them once in three days', async () => {
    const created = await prisma.user.create({
      data: {
        email: 'new-runner@example.com',
        password: 'hash',
        firstName: 'New',
        lastName: 'Runner',
        athlete: {
          create: { coachAthletes: { create: { userId: COACH_USER_ID } } },
        },
      },
      include: { athlete: true },
    });
    const athleteId = created.athlete!.athleteId;
    const alerts = async () =>
      (await service.getCoachDashboard(coach)).athletes.find(
        (a) => a.athleteId === athleteId,
      )!.alerts;
    expect(await alerts()).toEqual([
      { type: 'not_connected', remindedAt: null },
    ]);

    const emit = jest.fn();
    const nudges = new ConnectNudgeService(
      prisma,
      { get: () => 'https://app.example.com/' } as never,
      { emit } as never,
    );
    const now = new Date();
    // A double click sends one email
    const results = await Promise.allSettled([
      nudges.remind(COACH_USER_ID, athleteId, now),
      nudges.remind(COACH_USER_ID, athleteId, now),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][1].payload).toEqual({
      type: 'connect-nudge',
      to: 'new-runner@example.com',
      params: {
        coachName: expect.any(String),
        name: 'New',
        url: 'https://app.example.com/dashboard/settings?tab=connectors',
      },
    });
    expect(await alerts()).toEqual([
      { type: 'not_connected', remindedAt: now.toISOString() },
    ]);

    await expect(
      nudges.remind(
        COACH_USER_ID,
        athleteId,
        new Date(now.getTime() + 2 * DAY_MS),
      ),
    ).rejects.toMatchObject({ status: 429 });
    await nudges.remind(
      COACH_USER_ID,
      athleteId,
      new Date(now.getTime() + 3 * DAY_MS),
    );
    expect(emit).toHaveBeenCalledTimes(2);

    // Someone else's athlete, then one who connected a watch
    await expect(
      nudges.remind(DELETED_USER_ID, athleteId),
    ).rejects.toMatchObject({ status: 404 });
    await prisma.providerAccount.create({
      data: { athleteId, provider: 'STRAVA', accessToken: 'token' },
    });
    await expect(
      nudges.remind(
        COACH_USER_ID,
        athleteId,
        new Date(now.getTime() + 9 * DAY_MS),
      ),
    ).rejects.toMatchObject({ status: 400 });
    // Connected and nothing recorded yet: the usual alert
    expect(await alerts()).toEqual([{ type: 'inactive', days: null }]);
  });

  it('lists nothing to watch for an athlete who trains steadily', async () => {
    await prisma.athleteInjury.updateMany({ data: { status: 'RESOLVED' } });
    await prisma.event.update({
      where: { eventId: 3002 },
      data: { endDate: new Date(), startDate: new Date(Date.now() - 3600_000) },
    });
    expect((await row()).alerts).toEqual([]);
  });
});
