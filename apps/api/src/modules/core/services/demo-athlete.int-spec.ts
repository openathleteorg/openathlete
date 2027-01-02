import { athleteDigestResultSchema } from '@openathlete/shared';

import { isDemoEmail } from 'src/common/utils/demo-athlete';
import { AccountDeletionService } from 'src/modules/auth/services/account-deletion.service';
import { CustomMetricService } from 'src/modules/monitoring/services/custom-metric.service';
import { MonitoringService } from 'src/modules/monitoring/services/monitoring.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';
import { SubscriptionService } from 'src/modules/subscription/services/subscription.service';

import { AthleteService } from './athlete.service';
import { DEMO_WEEKS, DemoAthleteService } from './demo-athlete.service';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );
}

describe('Demo athlete (PostgreSQL)', () => {
  let prisma: PrismaService;
  let billing: { billingEnabled: boolean; sellsCoachPlans: boolean };
  let subscriptions: SubscriptionService;
  let deletion: AccountDeletionService;
  let demos: DemoAthleteService;
  let athletes: AthleteService;
  const analytics = { capture: jest.fn() };
  const queue = { addActivityProcessingJob: jest.fn() };
  let seq = 0;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    billing = { billingEnabled: true, sellsCoachPlans: true };
    subscriptions = new SubscriptionService(prisma, billing as never);
    deletion = new AccountDeletionService(prisma, billing as never);
    demos = new DemoAthleteService(
      prisma,
      deletion,
      queue as never,
      analytics as never,
    );
    athletes = new AthleteService(
      prisma,
      null as never,
      null as never,
      null as never,
      demos,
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
    billing.billingEnabled = true;
    analytics.capture.mockClear();
    queue.addActivityProcessingJob.mockReset().mockResolvedValue(undefined);
  });

  const user = (data: { roles?: ('ATHLETE' | 'COACH')[] } = {}) =>
    prisma.user.create({
      data: {
        email: `user-${++seq}@example.com`,
        password: 'x',
        firstName: 'A',
        lastName: 'B',
        language: 'EN',
        ...data,
        athlete: { create: {} },
      },
      include: { athlete: true },
    });

  const events = (name: string) =>
    analytics.capture.mock.calls.filter(([, event]) => event === name);

  it('adds a runner with eight weeks of training, which counts in no limit', async () => {
    const coach = await user({ roles: ['COACH'] });
    const now = new Date('2027-03-10T12:00:00Z');
    const { athleteId } = await demos.add(coach.userId, now);

    const demo = await prisma.user.findFirstOrThrow({
      where: { athlete: { athleteId } },
      omit: { password: false, pushToken: false },
    });
    expect(demo.demoOwnerId).toBe(coach.userId);
    // Nobody can sign in to it, and nothing can reach it
    expect(demo.password).toBe('');
    expect(isDemoEmail(demo.email)).toBe(true);
    expect(demo.onboardingCompleted).toBe(false);
    // A session typed in zones (15' Z2) works on it, as on a new athlete
    expect(
      await prisma.trainingZone.count({
        where: { athleteId, type: 'HEARTRATE' },
      }),
    ).toBe(5);
    expect(demo.pushToken).toBeNull();
    expect(demo).toMatchObject({
      emailWeekly: false,
      emailRecap: false,
      emailTips: false,
      trainingReminders: false,
    });

    // A digest written in advance, the coach's to read: no model ran
    const digest = await prisma.aiInsight.findFirstOrThrow({
      where: { userId: coach.userId, athleteId },
    });
    expect(digest).toMatchObject({
      kind: 'ATHLETE_DIGEST',
      status: 'READY',
      subjectKey: `athlete:${athleteId}`,
    });
    expect(
      athleteDigestResultSchema.safeParse(digest.result).data?.headline,
    ).toContain('Alex');

    const activities = await prisma.event.findMany({
      where: { athleteId, type: 'ACTIVITY' },
      orderBy: { startDate: 'asc' },
    });
    const planned = await prisma.event.findMany({
      where: { athleteId, type: 'TRAINING' },
      include: { training: true },
    });
    // Four sessions a week, a few missed, and two weeks planned ahead
    expect(activities.length).toBeGreaterThan(DEMO_WEEKS * 4 * 0.8);
    expect(activities.at(-1)!.startDate < now).toBe(true);
    expect(
      now.getTime() - activities[0].startDate.getTime(),
    ).toBeLessThanOrEqual((DEMO_WEEKS + 1) * 7 * 24 * 3600 * 1000);
    expect(planned.some((event) => event.startDate > now)).toBe(true);
    expect(
      planned.filter((event) => event.training?.relatedActivityId),
    ).toHaveLength(activities.length);
    // Processed as a history import: the load, and no notification
    expect(queue.addActivityProcessingJob).toHaveBeenCalledTimes(
      activities.length,
    );
    expect(queue.addActivityProcessingJob.mock.calls[0][2]).toBe(true);

    expect(await subscriptions.coachedAthletes(coach.userId)).toBe(0);
    expect(events('demo_athlete_added')).toHaveLength(1);
    // A demo gives no right: the coach tools are the Coach plans'
    expect(
      (
        await prisma.subscription.findUnique({
          where: { userId: coach.userId },
        })
      )?.coachToolsPreviewEndsAt ?? null,
    ).toBeNull();
  });

  it('counts a session as done only once it has ended', async () => {
    const first = await user({ roles: ['COACH'] });
    const noon = new Date('2027-03-10T12:00:00Z');
    const sample = await demos.add(first.userId, noon);
    const session = await prisma.event.findFirstOrThrow({
      where: {
        athleteId: sample.athleteId,
        type: 'TRAINING',
        startDate: { lt: noon },
      },
      orderBy: { startDate: 'desc' },
    });
    // Twenty minutes into that session: the athlete is still running
    const now = new Date(session.startDate.getTime() + 20 * 60 * 1000);
    const coach = await user({ roles: ['COACH'] });
    const { athleteId } = await demos.add(coach.userId, now);
    const unfinished = await prisma.event.count({
      where: { athleteId, type: 'ACTIVITY', endDate: { gt: now } },
    });
    expect(unfinished).toBe(0);
  });

  it('shows a norm and a recent dip of HRV and sleep to the coach', async () => {
    const coach = await user({ roles: ['COACH'] });
    const now = new Date('2027-03-10T12:00:00Z');
    const { athleteId } = await demos.add(coach.userId, now);

    const monitoring = new MonitoringService(
      prisma,
      new CustomMetricService(prisma, {} as FeatureAccessService),
    );
    const series = await monitoring.loadSeries(
      [{ athleteId, timeZone: null }],
      now,
      coach.userId,
    );
    const readiness = monitoring.assess(series.get(athleteId)!);
    expect(readiness.level).toBe('alert');
    expect(
      readiness.signals
        .filter((signal) => signal.level === 'alert')
        .map((signal) => signal.metricType)
        .sort(),
    ).toEqual(['HOOPER_INDEX', 'HRV_LAST_NIGHT_AVG', 'SLEEP_DURATION']);
    expect(readiness.building).toEqual([]);
    const hooper = await prisma.athleteMetric.count({
      where: { athleteId, type: 'HOOPER_INDEX' },
    });
    // Twice a week over the 75 days
    expect(hooper).toBeGreaterThanOrEqual(20);
    expect(
      await prisma.coachMonitoringEpisode.findMany({
        where: { athleteId },
        select: { metricKey: true, startedOn: true, notifiedAt: true },
        orderBy: { metricKey: 'asc' },
      }),
    ).toEqual([
      {
        metricKey: 'HRV_LAST_NIGHT_AVG',
        startedOn: new Date('2027-03-06T00:00:00Z'),
        notifiedAt: now,
      },
      {
        metricKey: 'SLEEP_DURATION',
        startedOn: new Date('2027-03-06T00:00:00Z'),
        notifiedAt: now,
      },
    ]);
  });

  it('lets the coach take five real athletes besides the demo', async () => {
    const coach = await user({ roles: ['COACH'] });
    await demos.add(coach.userId);
    for (let i = 0; i < 4; i++) {
      const athlete = await user();
      await prisma.coachAthlete.create({
        data: { userId: coach.userId, athleteId: athlete.athlete!.athleteId },
      });
    }
    await expect(
      subscriptions.admitAthlete(coach.userId),
    ).resolves.toBeUndefined();
    expect(await subscriptions.canAddAthlete(coach.userId)).toBe(true);
  });

  it('is only for a coach without athletes, and only one', async () => {
    const coach = await user({ roles: ['COACH'] });
    await demos.add(coach.userId);
    await expect(demos.add(coach.userId)).rejects.toMatchObject({
      status: 409,
    });

    const busy = await user({ roles: ['COACH'] });
    const athlete = await user();
    await prisma.coachAthlete.create({
      data: { userId: busy.userId, athleteId: athlete.athlete!.athleteId },
    });
    await expect(demos.add(busy.userId)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('is removed with all its data in one call', async () => {
    const coach = await user({ roles: ['COACH'] });
    const { athleteId } = await demos.add(coach.userId);
    await demos.remove(coach.userId);

    expect(
      await prisma.user.count({ where: { demoOwnerId: { not: null } } }),
    ).toBe(0);
    expect(await prisma.event.count({ where: { athleteId } })).toBe(0);
    expect(await prisma.coachAthlete.count()).toBe(0);
    expect(events('demo_athlete_removed')).toHaveLength(1);
    await expect(demos.remove(coach.userId)).rejects.toMatchObject({
      status: 404,
    });
    // The coach can add one again
    await demos.add(coach.userId);
  });

  it('is deleted, not just unlinked, when the coach removes it as an athlete', async () => {
    const coach = await user({ roles: ['COACH'] });
    const { athleteId } = await demos.add(coach.userId);
    await athletes.removeAthlete(coach.userId, athleteId);

    expect(
      await prisma.user.count({ where: { demoOwnerId: { not: null } } }),
    ).toBe(0);
    expect(await prisma.event.count({ where: { athleteId } })).toBe(0);
    expect(await prisma.coachAthlete.count()).toBe(0);
    expect(events('demo_athlete_removed')).toHaveLength(1);
  });

  it('shows its coach no address, and the mark of a demo', async () => {
    const coach = await user({ roles: ['COACH'] });
    const { athleteId } = await demos.add(coach.userId);
    const real = await user();
    await prisma.user.update({
      where: { userId: real.userId },
      data: { timeZone: 'America/Bogota' },
    });
    await prisma.coachAthlete.create({
      data: { userId: coach.userId, athleteId: real.athlete!.athleteId },
    });

    const listed = await athletes.getMyCoachedAthletes(coach.userId);
    expect(listed.map(({ athleteId: id, user: u }) => [id, u])).toEqual(
      expect.arrayContaining([
        [
          athleteId,
          expect.objectContaining({ email: '', demoOwnerId: coach.userId }),
        ],
        [
          real.athlete!.athleteId,
          expect.objectContaining({
            email: real.email,
            demoOwnerId: null,
            timeZone: 'America/Bogota',
          }),
        ],
      ]),
    );
  });

  it('goes with its coach’s account', async () => {
    const coach = await user({ roles: ['COACH'] });
    const other = await user();
    await demos.add(coach.userId);
    await deletion.deleteAccount(coach.userId);

    expect(await prisma.user.findMany({ select: { userId: true } })).toEqual([
      { userId: other.userId },
    ]);
    expect(await prisma.event.count()).toBe(0);
  });
});
