import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  ATHLETE_LIMIT_REACHED_ERROR,
  ApiEnvSchemaType,
  COACH_TOOLS_PREVIEW_DAYS,
  COACH_TRIAL_DAYS,
  COACH_TRIAL_USED_ERROR,
} from '@openathlete/shared';

import { AthleteInvitationService } from 'src/modules/auth/services/athlete-invitation.service';
import { CoachInvitationService } from 'src/modules/auth/services/coach-invitation.service';
import { CoachJoinLinkService } from 'src/modules/auth/services/coach-join-link.service';
import { CoachTrialScheduler } from 'src/modules/notification/lifecycle/coach-trial.scheduler';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { FeatureAccessService } from './feature-access.service';
import { SubscriptionService } from './subscription.service';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );
}

const DAY = 24 * 60 * 60 * 1000;

const MIGRATIONS = join(
  __dirname,
  '../../../../../../libs/database/prisma/schema/migrations',
);

/** The data statements of the migration that keeps the earlier rights */
function legacyStatements(): string[] {
  const folder = readdirSync(MIGRATIONS).find((name) =>
    name.endsWith('_legacy_coaching_and_coach_trial'),
  );
  const sql = readFileSync(join(MIGRATIONS, folder!, 'migration.sql'), 'utf8');
  return sql
    .split(';')
    .map((statement) =>
      statement
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .trim(),
    )
    .filter((statement) => statement.startsWith('UPDATE'));
}

describe('Coach plans, trial and earlier rights (PostgreSQL)', () => {
  let prisma: PrismaService;
  let billing: { billingEnabled: boolean; sellsCoachPlans: boolean };
  let subscriptions: SubscriptionService;
  let features: FeatureAccessService;
  let analytics: { capture: jest.Mock };
  let coachInvitations: CoachInvitationService;
  let athleteInvitations: AthleteInvitationService;
  let joinLinks: CoachJoinLinkService;
  let seq = 0;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    billing = { billingEnabled: true, sellsCoachPlans: true };
    subscriptions = new SubscriptionService(prisma, billing as never);
    analytics = { capture: jest.fn() };
    const config = {
      get: () => 'http://localhost',
    } as unknown as ConfigService<ApiEnvSchemaType, true>;
    features = new FeatureAccessService(
      subscriptions,
      billing as never,
      prisma,
      { get: () => undefined } as never,
      analytics as never,
    );
    const events = { emit: jest.fn() } as unknown as EventEmitter2;
    coachInvitations = new CoachInvitationService(
      prisma,
      config,
      events,
      features,
    );
    athleteInvitations = new AthleteInvitationService(
      prisma,
      config,
      events,
      features,
    );
    joinLinks = new CoachJoinLinkService(prisma, config, features);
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
  });

  const athlete = async (email = `athlete-${++seq}@example.com`) => {
    const user = await prisma.user.create({
      data: {
        email,
        password: 'x',
        firstName: 'A',
        lastName: 'Thlete',
        athlete: { create: {} },
      },
      include: { athlete: true },
    });
    return { userId: user.userId, athleteId: user.athlete!.athleteId, email };
  };

  /** A coach who already coaches some athletes, on a plan */
  const coach = async (
    athletes: number,
    subscription: Record<string, unknown> = {},
  ) => {
    const user = await prisma.user.create({
      data: {
        email: `coach-${++seq}@example.com`,
        password: 'x',
        firstName: 'Co',
        lastName: 'Ach',
        roles: ['COACH'],
      },
    });
    await prisma.subscription.create({
      data: { userId: user.userId, plan: 'FREE', ...subscription },
    });
    for (let i = 0; i < athletes; i++) {
      await prisma.coachAthlete.create({
        data: { userId: user.userId, athleteId: (await athlete()).athleteId },
      });
    }
    return user.userId;
  };

  const row = (userId: number) =>
    prisma.subscription.findUniqueOrThrow({ where: { userId } });
  const coached = (userId: number) =>
    prisma.coachAthlete.count({ where: { userId } });

  describe('the migration', () => {
    const subscriber = async (data: Record<string, unknown>) => {
      const user = await prisma.user.create({
        data: {
          email: `sub-${++seq}@example.com`,
          password: 'x',
          firstName: 'A',
          lastName: 'B',
        },
      });
      await prisma.subscription.create({
        data: { userId: user.userId, plan: 'SUPPORTER', ...data },
      });
      return user.userId;
    };

    it('keeps the coaching rights of every Supporter whose rights run, whoever bills them', async () => {
      const soon = new Date(Date.now() + 40 * DAY);
      const past = new Date(Date.now() - DAY);
      const kept = {
        stripe: await subscriber({ provider: 'stripe', status: 'active' }),
        lateStripe: await subscriber({
          provider: 'stripe',
          status: 'past_due',
        }),
        apple: await subscriber({
          provider: 'apple',
          status: 'active',
          currentPeriodEnd: soon,
        }),
        google: await subscriber({
          provider: 'google',
          status: 'active',
          currentPeriodEnd: soon,
        }),
        once: await subscriber({
          provider: 'stripe',
          status: 'active',
          billingInterval: 'once',
          currentPeriodEnd: soon,
        }),
        granted: await subscriber({ status: 'active' }),
      };
      const dropped = {
        canceled: await subscriber({ provider: 'stripe', status: 'canceled' }),
        appleExpired: await subscriber({
          provider: 'apple',
          status: 'active',
          currentPeriodEnd: past,
        }),
        onceLapsed: await subscriber({
          provider: 'stripe',
          status: 'active',
          billingInterval: 'once',
          currentPeriodEnd: past,
        }),
        free: await subscriber({ plan: 'FREE', status: 'active' }),
      };

      const statements = legacyStatements();
      expect(statements).toHaveLength(1);
      // Twice: a migration replayed by hand must change nothing more
      for (const sql of [...statements, ...statements]) {
        await prisma.$executeRawUnsafe(sql);
      }

      for (const [name, userId] of Object.entries(kept)) {
        expect([name, (await row(userId)).legacyCoaching]).toEqual([
          name,
          true,
        ]);
      }
      for (const [name, userId] of Object.entries(dropped)) {
        expect([name, (await row(userId)).legacyCoaching]).toEqual([
          name,
          false,
        ]);
      }

      // What it is for: nobody who subscribed before loses a right
      expect(await subscriptions.getMaxAthletesForUser(kept.stripe)).toBeNull();
      expect(await features.can(kept.apple, 'coach-columns' as never)).toBe(
        true,
      );
      // Someone who subscribes to Supporter afterwards has the new rights
      const later = await subscriber({ provider: 'stripe', status: 'active' });
      expect(await subscriptions.getMaxAthletesForUser(later)).toBe(5);
      expect(await features.can(later, 'coach-columns' as never)).toBe(false);
    });
  });

  describe('admitting one more athlete', () => {
    it('lets a free coach reach five without a trial', async () => {
      const userId = await coach(4);
      expect(await subscriptions.admitAthlete(userId)).toEqual({
        trialStarted: false,
      });
      expect((await row(userId)).coachTrialUsedAt).toBeNull();
    });

    it('starts the trial instead of refusing the sixth, once', async () => {
      const userId = await coach(5);
      const now = new Date('2027-01-10T09:00:00Z');
      expect(await subscriptions.admitAthlete(userId, now)).toEqual({
        trialStarted: true,
      });
      expect(await row(userId)).toMatchObject({
        coachTrialUsedAt: now,
        coachTrialEndsAt: new Date(now.getTime() + COACH_TRIAL_DAYS * DAY),
        // Started on its own: the coach is to be told
        coachTrialSeenAt: null,
      });
      // The trial runs: the limit is the Coach plan's, and nothing restarts
      expect(
        await subscriptions.admitAthlete(userId, new Date(now.getTime() + DAY)),
      ).toEqual({ trialStarted: false });
      expect((await row(userId)).coachTrialUsedAt).toEqual(now);
      expect(await subscriptions.getMaxAthletesForUser(userId)).toBe(15);
    });

    it('starts one trial when several athletes join together', async () => {
      const userId = await coach(5);
      const results = await Promise.all(
        [1, 2, 3, 4].map(() => subscriptions.admitAthlete(userId)),
      );
      expect(results.filter((result) => result.trialStarted)).toHaveLength(1);
    });

    it('refuses with ATHLETE_LIMIT_REACHED once the trial is over, and removes nobody', async () => {
      const userId = await coach(9, {
        coachTrialUsedAt: new Date(Date.now() - 40 * DAY),
        coachTrialEndsAt: new Date(Date.now() - 10 * DAY),
      });
      await expect(subscriptions.admitAthlete(userId)).rejects.toMatchObject({
        response: { code: ATHLETE_LIMIT_REACHED_ERROR, limit: 5 },
        status: 400,
      });
      expect(await coached(userId)).toBe(9);
      // The trial is used for good
      expect((await row(userId)).coachTrialEndsAt!.getTime()).toBeLessThan(
        Date.now(),
      );
    });

    it('applies each plan’s own limit', async () => {
      const full = await coach(15, { plan: 'COACH', status: 'active' });
      await expect(subscriptions.admitAthlete(full)).rejects.toMatchObject({
        response: { code: ATHLETE_LIMIT_REACHED_ERROR, limit: 15 },
      });
      // No trial hides behind a paid plan's limit
      expect((await row(full)).coachTrialUsedAt).toBeNull();

      const room = await coach(14, { plan: 'COACH', status: 'active' });
      expect((await subscriptions.admitAthlete(room)).trialStarted).toBe(false);
      const pro = await coach(16, { plan: 'COACH_PRO', status: 'active' });
      expect((await subscriptions.admitAthlete(pro)).trialStarted).toBe(false);
      const legacy = await coach(16, {
        plan: 'SUPPORTER',
        status: 'active',
        legacyCoaching: true,
      });
      expect((await subscriptions.admitAthlete(legacy)).trialStarted).toBe(
        false,
      );
      expect((await row(legacy)).coachTrialUsedAt).toBeNull();
      // A Supporter is an athlete's plan: the sixth athlete starts the trial
      const supporter = await coach(5, { plan: 'SUPPORTER', status: 'active' });
      expect((await subscriptions.admitAthlete(supporter)).trialStarted).toBe(
        true,
      );
    });

    it('counts the athletes followed through a club, each once', async () => {
      const userId = await coach(4);
      const club = await prisma.club.create({ data: { name: 'Club' } });
      const viaClub = await athlete();
      await prisma.coachAthlete.create({
        data: { userId, athleteId: viaClub.athleteId, clubId: club.clubId },
      });
      // Four on their own, one through the club: the sixth starts the trial
      expect(
        (await subscriptions.coachingOf(await row(userId)))?.athletes,
      ).toBe(5);
      expect((await subscriptions.admitAthlete(userId)).trialStarted).toBe(
        true,
      );
    });

    it('lets an athlete already followed through a club through, uncounted', async () => {
      const userId = await coach(5, {
        coachTrialUsedAt: new Date(Date.now() - 40 * DAY),
        coachTrialEndsAt: new Date(Date.now() - 10 * DAY),
      });
      const club = await prisma.club.create({ data: { name: 'Club' } });
      const member = await athlete();
      await prisma.coachAthlete.create({
        data: { userId, athleteId: member.athleteId, clubId: club.clubId },
      });
      // Over the limit, yet inviting this athlete adds nobody
      expect(
        (await subscriptions.admitAthlete(userId, new Date(), member.athleteId))
          .trialStarted,
      ).toBe(false);
      await expect(subscriptions.admitAthlete(userId)).rejects.toMatchObject({
        response: { code: ATHLETE_LIMIT_REACHED_ERROR },
      });
    });

    it('limits nothing and starts nothing on an instance that sells nothing', async () => {
      billing.billingEnabled = false;
      const userId = await coach(12);
      expect(await subscriptions.admitAthlete(userId)).toEqual({
        trialStarted: false,
      });
      expect((await row(userId)).coachTrialUsedAt).toBeNull();
      expect(await subscriptions.coachingOf(await row(userId))).toBeNull();
    });
  });

  describe('the trial started by the coach', () => {
    it('runs for thirty days, is known to the coach, and is used once', async () => {
      const userId = await coach(2);
      const now = new Date();
      const started = await subscriptions.startCoachTrial(userId, now);
      expect(started.coachTrialSeenAt).toEqual(now);
      expect(await subscriptions.getMaxAthletesForUser(userId)).toBe(15);
      expect(await subscriptions.coachingOf(started)).toMatchObject({
        athletes: 2,
        legacy: false,
        plansAvailable: true,
        trial: { status: 'running', unseen: false },
      });
      await expect(subscriptions.startCoachTrial(userId)).rejects.toMatchObject(
        { message: COACH_TRIAL_USED_ERROR, status: 409 },
      );
    });

    it('is refused to someone who already has the coach tools', async () => {
      const userId = await coach(0, { plan: 'COACH', status: 'active' });
      await expect(subscriptions.startCoachTrial(userId)).rejects.toMatchObject(
        { message: 'COACH_TRIAL_NOT_NEEDED', status: 409 },
      );
      expect((await row(userId)).coachTrialUsedAt).toBeNull();
    });

    it('is announced once when it started on its own', async () => {
      const userId = await coach(5);
      await subscriptions.admitAthlete(userId);
      expect(
        (await subscriptions.coachingOf(await row(userId)))?.trial.unseen,
      ).toBe(true);
      await subscriptions.markCoachTrialSeen(userId);
      const seenAt = (await row(userId)).coachTrialSeenAt;
      expect(seenAt).not.toBeNull();
      await subscriptions.markCoachTrialSeen(userId);
      expect((await row(userId)).coachTrialSeenAt).toEqual(seenAt);
      expect(
        (await subscriptions.coachingOf(await row(userId)))?.trial.unseen,
      ).toBe(false);
    });
  });

  // The five places that link a coach and an athlete all go through the
  // same admission: the sixth athlete starts the trial, whoever acts
  describe('the five ways an athlete joins a coach', () => {
    type Join = (coachUserId: number) => Promise<unknown>;

    const ways: [string, Join][] = [
      [
        'an athlete signs up with the coach’s invitation link',
        async (coachUserId) => {
          const invited = await athlete();
          await prisma.athleteInvitation.create({
            data: {
              email: invited.email,
              userId: coachUserId,
              token: `a-${invited.userId}`,
            },
          });
          return athleteInvitations.consumeInvitation(
            `a-${invited.userId}`,
            invited.userId,
          );
        },
      ],
      [
        'an athlete accepts the coach’s invitation in the app',
        async (coachUserId) => {
          const invited = await athlete();
          const { athleteInvitationId } = await prisma.athleteInvitation.create(
            {
              data: {
                email: invited.email,
                userId: coachUserId,
                token: `b-${invited.userId}`,
              },
            },
          );
          return athleteInvitations.acceptInvitation(
            invited.userId,
            athleteInvitationId,
          );
        },
      ],
      [
        'a coach signs in with the athlete’s invitation link',
        async (coachUserId) => {
          const inviting = await athlete();
          await prisma.coachInvitation.create({
            data: {
              email: 'whoever@example.com',
              athleteUserId: inviting.userId,
              token: `c-${inviting.userId}`,
            },
          });
          return coachInvitations.consumeInvitation(
            `c-${inviting.userId}`,
            coachUserId,
          );
        },
      ],
      [
        'a coach accepts the athlete’s invitation in the app',
        async (coachUserId) => {
          const inviting = await athlete();
          const me = await prisma.user.findUniqueOrThrow({
            where: { userId: coachUserId },
          });
          const { coachInvitationId } = await prisma.coachInvitation.create({
            data: {
              email: me.email,
              athleteUserId: inviting.userId,
              token: `d-${inviting.userId}`,
            },
          });
          return coachInvitations.acceptInvitation(
            coachUserId,
            coachInvitationId,
          );
        },
      ],
      [
        'an athlete opens the coach’s join link',
        async (coachUserId) => {
          const { token } = await joinLinks.getOrCreateLink(coachUserId);
          return joinLinks.accept((await athlete()).userId, token);
        },
      ],
    ];

    it.each(ways)('%s', async (_, join) => {
      const userId = await coach(5);

      // The sixth: linked, and the trial starts, with its event
      await join(userId);
      expect(await coached(userId)).toBe(6);
      const { coachTrialUsedAt, coachTrialSeenAt } = await row(userId);
      expect(coachTrialUsedAt).not.toBeNull();
      expect(coachTrialSeenAt).toBeNull();
      expect(
        analytics.capture.mock.calls.filter(
          ([, event]) => event === 'coach_trial_started',
        ),
      ).toEqual([[userId, 'coach_trial_started', { automatic: true }]]);

      // The seventh: linked under the trial, which does not start again
      await join(userId);
      expect(await coached(userId)).toBe(7);
      expect((await row(userId)).coachTrialUsedAt).toEqual(coachTrialUsedAt);
      expect(
        analytics.capture.mock.calls.filter(
          ([, event]) => event === 'coach_trial_started',
        ),
      ).toHaveLength(1);

      // After the trial: everyone stays, the next one is refused
      await prisma.subscription.update({
        where: { userId },
        data: { coachTrialEndsAt: new Date(Date.now() - DAY) },
      });
      await expect(join(userId)).rejects.toMatchObject({
        response: { code: ATHLETE_LIMIT_REACHED_ERROR, limit: 5 },
      });
      expect(await coached(userId)).toBe(7);
    });
  });
  describe('the trial over time', () => {
    const START = new Date('2027-01-10T09:00:00Z');
    const sentKinds = async (userId: number) =>
      (
        await prisma.lifecycleEmail.findMany({
          where: { userId },
          orderBy: { lifecycleEmailId: 'asc' },
        })
      ).map((email) => email.kind);

    function scheduler() {
      const transport = {
        isEnabled: () => true,
        send: jest.fn().mockResolvedValue(true),
      };
      const config = {
        get: (key: string) =>
          ({ EMAIL_SIGNATURE: 'Tristan', APP_URL: 'https://app.example' })[key],
      };
      return {
        transport,
        job: new CoachTrialScheduler(
          prisma,
          transport as never,
          config as never,
          subscriptions,
          billing as never,
          analytics as never,
        ),
      };
    }

    it('writes when the trial starts and five days before it ends, once each', async () => {
      const userId = await coach(5);
      await subscriptions.admitAthlete(userId, START);
      const { job, transport } = scheduler();
      const at = (days: number) => new Date(START.getTime() + days * DAY);

      expect(await job.sendEmails(at(0.1))).toBe(1);
      expect(await job.sendEmails(at(0.2))).toBe(0);
      expect(await job.sendEmails(at(12))).toBe(0);
      expect(await job.sendEmails(at(26))).toBe(1);
      expect(await job.sendEmails(at(27))).toBe(0);
      expect(await job.sendEmails(at(31))).toBe(0);

      expect(await sentKinds(userId)).toEqual([
        'COACH_TRIAL_STARTED',
        'COACH_TRIAL_ENDING',
      ]);
      const [started, ending] = transport.send.mock.calls.map(
        ([email]) => email as { to: string; subject: string; text: string },
      );
      // New accounts are written to in French
      expect(started.subject).toBe('votre essai Coach a commencé');
      expect(started.text).toContain("jusqu'à 15 athlètes");
      expect(ending.subject).toMatch(/^votre essai Coach se termine le /);
      // Prices come from the offers table
      expect(ending.text).toMatch(/12\s€ par mois ou 120\s€ par an/);
    });

    it('does not write of the end to someone who took a plan', async () => {
      const userId = await coach(5);
      await subscriptions.admitAthlete(userId, START);
      await prisma.subscription.update({
        where: { userId },
        data: { plan: 'COACH', status: 'active', provider: 'stripe' },
      });
      const { job } = scheduler();
      expect(await job.sendEmails(new Date(START.getTime() + 26 * DAY))).toBe(
        0,
      );
    });

    it('treats a plan bought during the trial, charged at its end, as taken', async () => {
      const userId = await coach(5);
      await subscriptions.admitAthlete(userId, START);
      // Stripe waits for the trial's end before the first charge: trialing
      await prisma.subscription.update({
        where: { userId },
        data: {
          plan: 'COACH',
          status: 'trialing',
          provider: 'stripe',
          stripeSubscriptionId: 'sub_during_trial',
        },
      });
      const { job } = scheduler();
      expect(await job.sendEmails(new Date(START.getTime() + 26 * DAY))).toBe(
        0,
      );
      const row = await prisma.subscription.findUniqueOrThrow({
        where: { userId },
      });
      expect(
        subscriptions.entitlements(row, new Date(START.getTime() + DAY)),
      ).toMatchObject({ maxCoachedAthletes: 15, coachTools: true });
      // Never offered again
      const coaching = await subscriptions.coachingOf(row, START);
      expect(coaching?.trial.status).not.toBe('available');
    });

    it('reports a trial that ended without a plan, in the hour after its end', async () => {
      const ended = await coach(7);
      const converted = await coach(7, { plan: 'COACH', status: 'active' });
      const end = new Date('2027-02-09T09:20:00Z');
      for (const userId of [ended, converted]) {
        await prisma.subscription.update({
          where: { userId },
          data: { coachTrialUsedAt: START, coachTrialEndsAt: end },
        });
      }
      const { job } = scheduler();

      // The hour is not over yet, then it is, then it is long past
      expect(await job.reportExpired(new Date('2027-02-09T09:47:00Z'))).toBe(0);
      expect(await job.reportExpired(new Date('2027-02-09T10:47:00Z'))).toBe(1);
      expect(await job.reportExpired(new Date('2027-02-09T11:47:00Z'))).toBe(0);
      expect(
        analytics.capture.mock.calls.filter(
          ([, event]) => event === 'coach_trial_expired',
        ),
      ).toEqual([
        [ended, 'coach_trial_expired', { athletes: 7 }, expect.anything()],
      ]);
    });
  });
  describe('the coach tools preview', () => {
    const joinFirst = async (coachUserId: number) => {
      const { token } = await joinLinks.getOrCreateLink(coachUserId);
      return joinLinks.accept((await athlete()).userId, token);
    };
    const started = () =>
      analytics.capture.mock.calls.filter(
        ([, event]) => event === 'coach_tools_preview_started',
      );

    it('gives the coach tools only, once, at the first athlete', async () => {
      const userId = await coach(0);
      const before = Date.now();
      await joinFirst(userId);

      const { coachToolsPreviewEndsAt, coachTrialUsedAt } = await row(userId);
      expect(coachToolsPreviewEndsAt!.getTime()).toBeGreaterThanOrEqual(
        before + COACH_TOOLS_PREVIEW_DAYS * DAY,
      );
      // The tools, not the trial's athletes, and the trial left to take
      expect(await features.can(userId, 'coach-columns' as never)).toBe(true);
      expect(await subscriptions.getMaxAthletesForUser(userId)).toBe(5);
      expect(coachTrialUsedAt).toBeNull();
      expect(
        (await subscriptions.coachingOf(await row(userId)))?.trial.status,
      ).toBe('available');
      expect(started()).toEqual([
        [userId, 'coach_tools_preview_started', { source: 'athlete' }],
      ]);

      // A second athlete, or a first one again later, gives nothing more
      await joinFirst(userId);
      await prisma.coachAthlete.deleteMany({ where: { userId } });
      await prisma.subscription.update({
        where: { userId },
        data: { coachToolsPreviewEndsAt: new Date(Date.now() - DAY) },
      });
      await joinFirst(userId);
      expect(started()).toHaveLength(1);
      expect(await features.can(userId, 'coach-columns' as never)).toBe(false);
    });

    it('is not given after a Coach trial, nor to a coach who has the tools', async () => {
      const tried = await coach(0, {
        coachTrialUsedAt: new Date(Date.now() - 60 * DAY),
        coachTrialEndsAt: new Date(Date.now() - 30 * DAY),
      });
      const paying = await coach(0, { plan: 'COACH', status: 'active' });
      for (const userId of [tried, paying]) {
        await joinFirst(userId);
        expect((await row(userId)).coachToolsPreviewEndsAt).toBeNull();
      }
      expect(started()).toHaveLength(0);
    });

    it('leaves the Coach trial to start by hand during the preview', async () => {
      const userId = await coach(0);
      await joinFirst(userId);
      const trial = await subscriptions.startCoachTrial(userId);
      expect(trial.coachTrialUsedAt).not.toBeNull();
      expect(await subscriptions.getMaxAthletesForUser(userId)).toBe(15);
    });

    it('gives nothing on an instance that sells nothing', async () => {
      billing.billingEnabled = false;
      const userId = await coach(0);
      await joinFirst(userId);
      expect((await row(userId)).coachToolsPreviewEndsAt).toBeNull();
      expect(started()).toHaveLength(0);
    });

    it('reports its end and writes once, unless the coach kept the tools', async () => {
      const ended = await coach(1);
      const kept = await coach(1, { plan: 'COACH', status: 'active' });
      const end = new Date('2027-02-09T09:20:00Z');
      for (const userId of [ended, kept]) {
        await prisma.subscription.update({
          where: { userId },
          data: { coachToolsPreviewEndsAt: end },
        });
      }
      const transport = {
        isEnabled: () => true,
        send: jest.fn().mockResolvedValue(true),
      };
      const job = new CoachTrialScheduler(
        prisma,
        transport as never,
        {
          get: (key: string) =>
            ({ EMAIL_SIGNATURE: 'Tristan', APP_URL: 'https://app.example' })[
              key
            ],
        } as never,
        subscriptions,
        billing as never,
        analytics as never,
      );

      expect(
        await job.reportPreviewsEnded(new Date('2027-02-09T10:47:00Z')),
      ).toBe(2);
      expect(
        analytics.capture.mock.calls.filter(
          ([, event]) => event === 'coach_tools_preview_ended',
        ),
      ).toEqual([
        [
          ended,
          'coach_tools_preview_ended',
          { athletes: 1, kept_coach_tools: false },
          expect.anything(),
        ],
        [
          kept,
          'coach_tools_preview_ended',
          { athletes: 1, kept_coach_tools: true },
          expect.anything(),
        ],
      ]);

      // Not before its end, once after it, and not days later
      expect(
        await job.sendPreviewEndedEmails(new Date('2027-02-09T09:00:00Z')),
      ).toBe(0);
      expect(
        await job.sendPreviewEndedEmails(new Date('2027-02-09T10:00:00Z')),
      ).toBe(1);
      expect(
        await job.sendPreviewEndedEmails(new Date('2027-02-10T10:00:00Z')),
      ).toBe(0);
      const [[email]] = transport.send.mock.calls as [
        [{ to: string; subject: string; text: string }],
      ];
      expect(email.subject).toBe('votre aperçu des outils coach est terminé');
      // The trial was never used: it is what the email offers
      expect(email.text).toContain('gratuitement pendant 30 jours');
    });
  });
});
