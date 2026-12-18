import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { CoachService } from 'src/modules/core/services/coach.service';
import { TrainingLoadService } from 'src/modules/core/services/training-load.service';
import { CustomMetricService } from 'src/modules/monitoring/services/custom-metric.service';
import { PushNotificationService } from 'src/modules/notification/services/push-notification.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { MonitoringEpisodeService } from './monitoring-episode.service';
import { MonitoringScheduler } from './monitoring.scheduler';
import { MonitoringService } from './monitoring.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const DAY_MS = 24 * 3600 * 1000;
/**
 * Noon UTC today: the dashboard reads the real clock, and noon is the same
 * calendar day for an athlete without a time zone
 */
const NOW = new Date(`${new Date().toISOString().slice(0, 10)}T12:00:00Z`);
const at = (daysLater: number) => new Date(NOW.getTime() + daysLater * DAY_MS);
const WAVE = [0, Math.SQRT2, 0, -Math.SQRT2];

describe('automatic alerts on the athlete’s norm (PostgreSQL)', () => {
  let prisma: PrismaService;
  let monitoring: MonitoringService;
  let coachService: CoachService;
  const sendPushNotification = jest.fn(() => Promise.resolve(true));
  const schedulerFor = (canAsCoach = true) =>
    new MonitoringScheduler(
      prisma,
      monitoring,
      new MonitoringEpisodeService(prisma, {
        sendPushNotification,
      } as unknown as PushNotificationService),
      {
        canAsCoach: () => Promise.resolve(canAsCoach),
      } as unknown as FeatureAccessService,
    );

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    monitoring = new MonitoringService(
      prisma,
      new CustomMetricService(prisma, {} as FeatureAccessService),
    );
    coachService = new CoachService(
      prisma,
      {
        getTrainingLoadMetrics: () => Promise.reject(new Error('no load')),
      } as unknown as TrainingLoadService,
      monitoring,
      new MonitoringEpisodeService(prisma, {
        sendPushNotification,
      } as unknown as PushNotificationService),
    );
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
        language: 'EN',
        athlete: { create: {} },
      },
      select: { userId: true, athlete: { select: { athleteId: true } } },
    });
    return { userId: user.userId, athleteId: user.athlete!.athleteId };
  };

  const setUp = async () => {
    const coach = await person('coach');
    const lea = await person('Lea');
    await prisma.coachAthlete.create({
      data: { userId: coach.userId, athleteId: lea.athleteId },
    });
    const user = {
      userId: coach.userId,
      athlete: { athleteId: coach.athleteId },
      coachAthletes: [{ athleteId: lea.athleteId }],
    } as AuthUser;
    return { user, coach, lea };
  };

  const day = (offset: number) =>
    new Date(at(offset).toISOString().slice(0, 10));

  /** 60 days of HRV around 60 ms, ending 7 days before NOW */
  const seedNorm = (athleteId: number) =>
    prisma.athleteMetric.createMany({
      data: Array.from({ length: 60 }, (_, index) => ({
        athleteId,
        type: 'HRV_LAST_NIGHT_AVG' as const,
        date: day(index - 66),
        value: 60 * Math.exp(0.08 * WAVE[index % 4]),
        source: 'GARMIN' as const,
      })),
    });

  /** One value a night, from `from` days ago to `to` days ago */
  const nights = (athleteId: number, value: number, from: number, to: number) =>
    Promise.all(
      Array.from({ length: from - to + 1 }, (_, index) =>
        prisma.athleteMetric.upsert({
          where: {
            athleteId_type_date: {
              athleteId,
              type: 'HRV_LAST_NIGHT_AVG',
              date: day(-(to + index)),
            },
          },
          create: {
            athleteId,
            type: 'HRV_LAST_NIGHT_AVG',
            date: day(-(to + index)),
            value,
            source: 'GARMIN',
          },
          update: { value },
        }),
      ),
    );

  it('opens one episode, notifies it once, even with the API and the worker', async () => {
    const { coach, lea } = await setUp();
    await seedNorm(lea.athleteId);
    await nights(lea.athleteId, 60, 6, 1);
    // The first run starts the pair from now: no push about the past
    await schedulerFor().evaluateAutoAlerts(at(0));
    expect(sendPushNotification).not.toHaveBeenCalled();

    // HRV drops for the whole week
    await nights(lea.athleteId, 45, 6, 0);
    const [api, worker] = await Promise.all([
      schedulerFor().evaluateAutoAlerts(at(0)),
      schedulerFor().evaluateAutoAlerts(at(0)),
    ]);
    expect(api + worker).toBe(1);
    expect(sendPushNotification).toHaveBeenCalledTimes(1);
    expect(sendPushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: coach.userId,
        title: 'Lea',
        body: expect.stringMatching(/below their norm for \d+ days \(45 ms/),
        data: expect.objectContaining({ type: 'monitoring_alert' }),
      }),
    );
    expect(await prisma.coachMonitoringEpisode.count()).toBe(1);

    // A new value the next day, still low: same episode, no new push
    await nights(lea.athleteId, 44, 0, -1);
    await schedulerFor().evaluateAutoAlerts(at(1));
    expect(sendPushNotification).toHaveBeenCalledTimes(1);
    expect(await prisma.coachMonitoringEpisode.count()).toBe(1);
  });

  it('closes the episode after two days back in the norm', async () => {
    const { lea } = await setUp();
    await seedNorm(lea.athleteId);
    await schedulerFor().evaluateAutoAlerts(at(-1));
    await nights(lea.athleteId, 45, 6, 0);
    await schedulerFor().evaluateAutoAlerts(at(0));
    expect(
      await prisma.coachMonitoringEpisode.findFirst({
        where: { resolvedAt: null },
      }),
    ).not.toBeNull();

    // Good nights for a week: the 7-day mean comes back
    await nights(lea.athleteId, 62, 0, -7);
    await schedulerFor().evaluateAutoAlerts(at(7));
    const first = await prisma.coachMonitoringEpisode.findFirstOrThrow();
    expect(first.resolvedAt).toBeNull();
    expect(first.normalSince).not.toBeNull();
    await schedulerFor().evaluateAutoAlerts(at(8));
    expect(
      (await prisma.coachMonitoringEpisode.findFirstOrThrow()).resolvedAt,
    ).not.toBeNull();
  });

  it('stays quiet for a coach who turned the push off, and shows the alert', async () => {
    const { user, coach, lea } = await setUp();
    await prisma.user.update({
      where: { userId: coach.userId },
      data: {
        coachDashboard: {
          version: 2,
          columns: ['readiness'],
          autoAlerts: { metrics: {}, push: false },
        },
      },
    });
    await seedNorm(lea.athleteId);
    await schedulerFor().evaluateAutoAlerts(at(-1));
    await nights(lea.athleteId, 45, 6, 0);
    await schedulerFor().evaluateAutoAlerts(at(0));
    expect(sendPushNotification).not.toHaveBeenCalled();
    expect(await prisma.coachMonitoringEpisode.count()).toBe(1);

    const [row] = (
      await coachService.getCoachDashboard(user, undefined, { readiness: true })
    ).athletes;
    expect(row.readiness).toMatchObject({
      level: 'alert',
      latestSource: 'GARMIN',
      signals: [expect.objectContaining({ kind: 'hrv', level: 'alert' })],
    });
    expect(row.alerts).toContainEqual(
      expect.objectContaining({
        type: 'baseline',
        metricKey: 'HRV_LAST_NIGHT_AVG',
      }),
    );
  });

  it('never alerts a coach without the tool who never turned them on', async () => {
    const { lea } = await setUp();
    await seedNorm(lea.athleteId);
    await schedulerFor(false).evaluateAutoAlerts(at(-1));
    await nights(lea.athleteId, 45, 6, 0);
    await schedulerFor(false).evaluateAutoAlerts(at(0));
    expect(await prisma.coachMonitoringEpisode.count()).toBe(0);
  });

  it('marks signals seen: faded, out of the counts, until a new one', async () => {
    const { user, coach, lea } = await setUp();
    await seedNorm(lea.athleteId);
    await schedulerFor().evaluateAutoAlerts(at(-1));
    await nights(lea.athleteId, 45, 6, 0);
    await schedulerFor().evaluateAutoAlerts(at(0));

    const episodes = new MonitoringEpisodeService(prisma, {
      sendPushNotification,
    } as unknown as PushNotificationService);
    await expect(
      episodes.acknowledge(coach.userId, lea.athleteId + 99),
    ).rejects.toThrow();
    expect(await episodes.acknowledge(coach.userId, lea.athleteId)).toEqual({
      acknowledged: 1,
    });

    const [row] = (
      await coachService.getCoachDashboard(user, undefined, { readiness: true })
    ).athletes;
    expect(row.readiness).toMatchObject({
      level: 'ok',
      signals: [expect.objectContaining({ kind: 'hrv', acknowledged: true })],
    });
    expect(row.alerts.some((alert) => alert.type === 'baseline')).toBe(false);
  });

  it("reads the coach's custom measures: their norm and the latest value", async () => {
    const { user, coach, lea } = await setUp();
    const { customMetricId } = await prisma.customMetric.create({
      data: {
        coachUserId: coach.userId,
        name: 'CMJ',
        unit: 'cm',
        direction: 'UP',
      },
    });
    await prisma.customMetricValue.createMany({
      data: [
        ...Array.from({ length: 30 }, (_, index) => ({
          customMetricId,
          athleteId: lea.athleteId,
          date: day(2 * index - 66),
          value: 40 + WAVE[index % 4],
        })),
        { customMetricId, athleteId: lea.athleteId, date: day(-1), value: 33 },
      ],
    });

    const [row] = (
      await coachService.getCoachDashboard(user, undefined, { readiness: true })
    ).athletes;
    expect(row.customMetrics).toEqual({
      [`custom:${customMetricId}`]: {
        value: 33,
        date: day(-1).toISOString().slice(0, 10),
      },
    });
    expect(row.readiness).toMatchObject({
      signals: [expect.objectContaining({ kind: 'custom', customMetricId })],
    });
  });

  it('sends a teaser instead of the state without the tool', async () => {
    const { user, lea } = await setUp();
    await seedNorm(lea.athleteId);
    const [row] = (await coachService.getCoachDashboard(user)).athletes;
    expect(row.readiness).toEqual({ locked: true });
  });

  it('answers for 150 athletes in under 1.5 s', async () => {
    const coach = await person('busy-coach');
    const athletes = await Promise.all(
      Array.from({ length: 150 }, (_, index) => person(`athlete-${index}`)),
    );
    await prisma.coachAthlete.createMany({
      data: athletes.map((athlete) => ({
        userId: coach.userId,
        athleteId: athlete.athleteId,
      })),
    });
    const types = [
      'HRV_LAST_NIGHT_AVG',
      'HR_REST',
      'SLEEP_DURATION',
      'WEIGHT',
    ] as const;
    await prisma.athleteMetric.createMany({
      data: athletes.flatMap((athlete) =>
        types.flatMap((type) =>
          Array.from({ length: 75 }, (_, index) => ({
            athleteId: athlete.athleteId,
            type,
            date: day(-index),
            value: 50 + WAVE[index % 4],
          })),
        ),
      ),
    });
    const user = {
      userId: coach.userId,
      athlete: { athleteId: coach.athleteId },
      coachAthletes: athletes.map((athlete) => ({
        athleteId: athlete.athleteId,
      })),
    } as AuthUser;

    // The real training load, as in production: one call per athlete
    const withLoad = new CoachService(
      prisma,
      new TrainingLoadService(prisma, new CaslAbilityFactory()),
      monitoring,
      new MonitoringEpisodeService(prisma, {
        sendPushNotification,
      } as unknown as PushNotificationService),
    );
    // Once to warm the connection and the query plans
    await withLoad.getCoachDashboard(user, undefined, { readiness: true });
    const started = performance.now();
    const { athletes: rows } = await withLoad.getCoachDashboard(
      user,
      undefined,
      { readiness: true },
    );
    const elapsed = performance.now() - started;
    expect(rows).toHaveLength(150);
    // 670 to 830 ms on GitHub's shared runners: the bound catches a slow
    // regression, not runner noise
    expect(elapsed).toBeLessThan(1500);
  }, 60_000);
});
