import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  ATHLETE_LIMIT_REACHED_ERROR,
  ApiEnvSchemaType,
  COACH_TRIAL_DAYS,
} from '@openathlete/shared';

import { CoachCapacityEvent, SendEmailEvent } from 'src/events';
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
  let events: { emit: jest.Mock };
  let seq = 0;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    billing = { billingEnabled: true, sellsCoachPlans: true };
    events = { emit: jest.fn() };
    subscriptions = new SubscriptionService(
      prisma,
      billing as never,
      events as unknown as EventEmitter2,
    );
    analytics = { capture: jest.fn() };
    const config = {
      get: () => 'http://localhost',
    } as unknown as ConfigService<ApiEnvSchemaType, true>;
    features = new FeatureAccessService(
      subscriptions,
      billing as never,
      prisma,
      { get: () => undefined } as never,
    );
    const emitter = events as unknown as EventEmitter2;
    coachInvitations = new CoachInvitationService(
      prisma,
      config,
      emitter,
      features,
    );
    athleteInvitations = new AthleteInvitationService(
      prisma,
      config,
      emitter,
      features,
    );
    joinLinks = new CoachJoinLinkService(
      prisma,
      config,
      features,
      undefined,
      emitter,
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
    events.emit.mockClear();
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
  /** The earlier trial, given without a card until December 2026 */
  const trialWithoutCard = (start: Date) => ({
    coachTrialUsedAt: start,
    coachTrialEndsAt: new Date(start.getTime() + COACH_TRIAL_DAYS * DAY),
  });
  const stripeSubscription = (
    status: string,
    over: { lookupKey?: string; trialEnd?: Date } = {},
  ) =>
    ({
      id: 'sub_coach',
      customer: 'cus_coach',
      status,
      cancel_at_period_end: false,
      trial_end: over.trialEnd
        ? Math.floor(over.trialEnd.getTime() / 1000)
        : null,
      items: {
        data: [
          {
            price: {
              lookup_key: over.lookupKey ?? 'coach_12000_year',
              unit_amount: 12000,
              currency: 'eur',
              recurring: { interval: 'year' },
            },
          },
        ],
      },
    }) as never;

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
    it('lets a free coach reach five', async () => {
      const userId = await coach(4);
      await expect(subscriptions.admitAthlete(userId)).resolves.toBeUndefined();
    });

    it('refuses the sixth with ATHLETE_LIMIT_REACHED, and starts no trial', async () => {
      const userId = await coach(5);
      await expect(subscriptions.admitAthlete(userId)).rejects.toMatchObject({
        response: { code: ATHLETE_LIMIT_REACHED_ERROR, limit: 5 },
        status: 400,
      });
      expect(await row(userId)).toMatchObject({
        coachTrialUsedAt: null,
        coachTrialEndsAt: null,
      });
      expect(await subscriptions.getMaxAthletesForUser(userId)).toBe(5);
    });

    it('leaves a trial given without a card running to its end', async () => {
      const now = new Date('2027-01-10T09:00:00Z');
      const userId = await coach(9, trialWithoutCard(now));
      await expect(
        subscriptions.admitAthlete(userId, new Date(now.getTime() + DAY)),
      ).resolves.toBeUndefined();
      expect(await subscriptions.getMaxAthletesForUser(userId)).toBe(15);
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
      await expect(subscriptions.admitAthlete(room)).resolves.toBeUndefined();
      const pro = await coach(16, { plan: 'COACH_PRO', status: 'active' });
      await expect(subscriptions.admitAthlete(pro)).resolves.toBeUndefined();
      const legacy = await coach(16, {
        plan: 'SUPPORTER',
        status: 'active',
        legacyCoaching: true,
      });
      await expect(subscriptions.admitAthlete(legacy)).resolves.toBeUndefined();
      expect((await row(legacy)).coachTrialUsedAt).toBeNull();
      // A Supporter is an athlete's plan: the sixth athlete needs Coach
      const supporter = await coach(5, { plan: 'SUPPORTER', status: 'active' });
      await expect(subscriptions.admitAthlete(supporter)).rejects.toMatchObject(
        { response: { code: ATHLETE_LIMIT_REACHED_ERROR, limit: 5 } },
      );
    });

    it('counts the athletes followed through a club, each once', async () => {
      const userId = await coach(4);
      const club = await prisma.club.create({ data: { name: 'Club' } });
      const viaClub = await athlete();
      await prisma.coachAthlete.create({
        data: { userId, athleteId: viaClub.athleteId, clubId: club.clubId },
      });
      // Four on their own, one through the club: the sixth is refused
      expect(
        (await subscriptions.coachingOf(await row(userId)))?.athletes,
      ).toBe(5);
      await expect(subscriptions.admitAthlete(userId)).rejects.toMatchObject({
        response: { code: ATHLETE_LIMIT_REACHED_ERROR, limit: 5 },
      });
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
      await expect(
        subscriptions.admitAthlete(userId, new Date(), member.athleteId),
      ).resolves.toBeUndefined();
      await expect(subscriptions.admitAthlete(userId)).rejects.toMatchObject({
        response: { code: ATHLETE_LIMIT_REACHED_ERROR },
      });
    });

    it('limits nothing and starts nothing on an instance that sells nothing', async () => {
      billing.billingEnabled = false;
      const userId = await coach(12);
      await expect(subscriptions.admitAthlete(userId)).resolves.toBeUndefined();
      expect(await subscriptions.coachingOf(await row(userId))).toBeNull();
    });
  });

  describe('the days without a charge of a first Coach plan', () => {
    const trialEnd = new Date(Date.now() + COACH_TRIAL_DAYS * DAY);

    it('are used for good once Stripe says the plan started with them', async () => {
      const userId = await coach(5);
      expect(
        (await subscriptions.coachingOf(await row(userId)))?.trial.status,
      ).toBe('available');

      const saved = await subscriptions.saveStripeSubscription(
        userId,
        'cus_coach',
        stripeSubscription('trialing', { trialEnd }),
      );
      expect(saved).toMatchObject({ plan: 'COACH', status: 'trialing' });
      expect(saved.coachTrialUsedAt).not.toBeNull();
      // The coach chose it: nothing to announce at their next visit
      expect(saved.coachTrialSeenAt).not.toBeNull();
      expect(await subscriptions.getMaxAthletesForUser(userId)).toBe(15);
      expect(await subscriptions.coachingOf(saved)).toMatchObject({
        trial: { status: 'over', unseen: false },
      });

      // Stripe tells again, then charges: the first day stays the first
      const again = await subscriptions.updateSubscriptionFromWebhook(
        stripeSubscription('active'),
      );
      expect(again.coachTrialUsedAt).toEqual(saved.coachTrialUsedAt);
    });

    it('are spent by a plan charged at once too: leaving and coming back gives none', async () => {
      const paid = await coach(5);
      const coachPlan = await subscriptions.saveStripeSubscription(
        paid,
        'cus_coach',
        stripeSubscription('active'),
      );
      expect(coachPlan.coachTrialUsedAt).not.toBeNull();
      expect((await subscriptions.coachingOf(coachPlan))?.trial.status).toBe(
        'over',
      );
    });

    it('tell that a plan may have made room, for the athletes who wait', async () => {
      const userId = await coach(5);
      await subscriptions.saveStripeSubscription(
        userId,
        'cus_coach',
        stripeSubscription('trialing', { trialEnd }),
      );
      expect(events.emit).toHaveBeenCalledWith(
        CoachCapacityEvent.SLUG,
        new CoachCapacityEvent({ userId }),
      );
      events.emit.mockClear();
      await subscriptions.updateSubscriptionFromWebhook(
        stripeSubscription('canceled'),
      );
      expect(events.emit).not.toHaveBeenCalled();
    });

    it('announce once a trial that started on its own, before December 2026', async () => {
      const userId = await coach(6, trialWithoutCard(new Date()));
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

  // Past the limit, a coach who acts is refused (the app shows the Coach
  // plans); an athlete who answers their coach waits, and is linked once
  // the coach's plan has room
  describe('the five ways an athlete joins a coach', () => {
    type Join = (coachUserId: number) => Promise<unknown>;

    const byAthlete: [string, Join][] = [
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
        'an athlete opens the coach’s join link',
        async (coachUserId) => {
          const { token } = await joinLinks.getOrCreateLink(coachUserId);
          return joinLinks.accept((await athlete()).userId, token);
        },
      ],
    ];

    const byCoach: [string, Join][] = [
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
          const me = await prisma.user.update({
            where: { userId: coachUserId },
            data: { emailVerifiedAt: new Date() },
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
    ];

    const waiting = (coachUserId: number) =>
      prisma.coachInvitation.count({
        where: { coachUserId, status: 'PENDING', awaitingCapacity: true },
      });

    it.each([...byAthlete, ...byCoach])(
      'links within the limit: %s',
      async (_, join) => {
        const userId = await coach(4);
        await join(userId);
        expect(await coached(userId)).toBe(5);
        expect(await waiting(userId)).toBe(0);
      },
    );

    it.each(byCoach)(
      'refuses the sixth and starts nothing: %s',
      async (_, join) => {
        const userId = await coach(5);
        await expect(join(userId)).rejects.toMatchObject({
          response: { code: ATHLETE_LIMIT_REACHED_ERROR, limit: 5 },
        });
        expect(await coached(userId)).toBe(5);
        expect((await row(userId)).coachTrialUsedAt).toBeNull();
      },
    );

    it.each(byAthlete)(
      'keeps the sixth waiting, tells the coach, and links once there is room: %s',
      async (_, join) => {
        const userId = await coach(5);

        expect(await join(userId)).toMatchObject({ waiting: true });
        expect(await coached(userId)).toBe(5);
        expect(await waiting(userId)).toBe(1);
        expect((await row(userId)).coachTrialUsedAt).toBeNull();
        expect(
          (await subscriptions.coachingOf(await row(userId)))?.waitingAthletes,
        ).toBe(1);
        // The invitation is spent: the athlete has nothing to answer again
        expect(
          await prisma.athleteInvitation.count({
            where: { userId, OR: [{ status: 'PENDING' }, { status: null }] },
          }),
        ).toBe(0);
        const emails = events.emit.mock.calls.filter(
          ([slug]) => slug === SendEmailEvent.SLUG,
        );
        expect(emails).toHaveLength(1);
        expect(emails[0][1].payload).toMatchObject({
          type: 'athlete-waiting',
          params: {
            athleteName: 'A Thlete',
            coach: { freeAthletes: 5, coachAthletes: 15, freeDays: 30 },
          },
        });

        // Still no room: nobody is let in
        await coachInvitations.admitWaiting(new CoachCapacityEvent({ userId }));
        expect(await coached(userId)).toBe(5);

        // The coach takes the plan: the athlete is linked, with no new answer
        await prisma.subscription.update({
          where: { userId },
          data: { plan: 'COACH', status: 'trialing', provider: 'stripe' },
        });
        await coachInvitations.admitWaiting(new CoachCapacityEvent({ userId }));
        expect(await coached(userId)).toBe(6);
        expect(await waiting(userId)).toBe(0);
        // Told twice by Stripe: linked once
        await coachInvitations.admitWaiting(new CoachCapacityEvent({ userId }));
        expect(await coached(userId)).toBe(6);
      },
    );

    it('lets in the oldest answers while the plan has room, and keeps the others', async () => {
      const userId = await coach(14, { plan: 'COACH', status: 'active' });
      const { token } = await joinLinks.getOrCreateLink(userId);
      const first = await athlete();
      await joinLinks.accept(first.userId, token);
      expect(await coached(userId)).toBe(15);
      const second = await athlete();
      const third = await athlete();
      await joinLinks.accept(second.userId, token);
      await joinLinks.accept(third.userId, token);
      // Asking twice keeps one request, and writes the coach once
      await joinLinks.accept(third.userId, token);
      expect(await waiting(userId)).toBe(2);
      expect(
        events.emit.mock.calls.filter(([slug]) => slug === SendEmailEvent.SLUG),
      ).toHaveLength(2);
      // On a paid plan the coach is told without a price
      const last = events.emit.mock.calls
        .filter(([slug]) => slug === SendEmailEvent.SLUG)
        .at(-1);
      expect(last?.[1].payload.params.coach).toBeNull();

      // One leaves: room for the oldest answer only
      await prisma.coachAthlete.deleteMany({
        where: { userId, athleteId: first.athleteId },
      });
      await coachInvitations.admitWaiting(new CoachCapacityEvent({ userId }));
      expect(await coached(userId)).toBe(15);
      expect(await waiting(userId)).toBe(1);
      expect(
        await prisma.coachAthlete.count({
          where: { userId, athleteId: second.athleteId },
        }),
      ).toBe(1);
    });

    it('forgets the wait once the two are linked another way', async () => {
      const userId = await coach(5);
      const { token } = await joinLinks.getOrCreateLink(userId);
      const late = await athlete();
      await joinLinks.accept(late.userId, token);
      expect(await waiting(userId)).toBe(1);

      // An athlete leaves, and the one who waited opens the link again
      const { athleteId } = await prisma.coachAthlete.findFirstOrThrow({
        where: { userId },
      });
      await prisma.coachAthlete.deleteMany({ where: { userId, athleteId } });
      expect(await joinLinks.accept(late.userId, token)).toMatchObject({
        alreadyLinked: false,
      });
      expect(await coached(userId)).toBe(5);
      expect(await waiting(userId)).toBe(0);
    });

    it('does not write the coach again for an athlete they refused', async () => {
      const userId = await coach(5);
      const { token } = await joinLinks.getOrCreateLink(userId);
      const refused = await athlete();
      await joinLinks.accept(refused.userId, token);
      await prisma.coachInvitation.updateMany({
        where: { coachUserId: userId },
        data: { status: 'REJECTED' },
      });
      events.emit.mockClear();

      expect(await joinLinks.accept(refused.userId, token)).toMatchObject({
        waiting: true,
      });
      expect(await waiting(userId)).toBe(1);
      expect(
        events.emit.mock.calls.filter(([slug]) => slug === SendEmailEvent.SLUG),
      ).toHaveLength(0);
    });

    it('shows the athlete who waits their coach’s name, never their address', async () => {
      const userId = await coach(5);
      const { token } = await joinLinks.getOrCreateLink(userId);
      const late = await athlete();
      await joinLinks.accept(late.userId, token);
      const sent = await coachInvitations.getSentInvitationsForAthlete(
        late.userId,
      );
      expect(sent).toMatchObject([{ awaitingCapacity: true, email: 'Co A.' }]);
      expect(JSON.stringify(sent)).not.toContain('@example.com');
    });

    it('promises no free days to a Stripe subscriber, whose plan changes at once', async () => {
      const userId = await coach(5, {
        plan: 'SUPPORTER',
        status: 'active',
        provider: 'stripe',
        stripeSubscriptionId: 'sub_supporter',
      });
      const { token } = await joinLinks.getOrCreateLink(userId);
      await joinLinks.accept((await athlete()).userId, token);
      const [, event] = events.emit.mock.calls.find(
        ([slug]) => slug === SendEmailEvent.SLUG,
      )!;
      expect(event.payload.params.coach).toMatchObject({ freeDays: null });
    });

    it('promises no free days to a coach who had them', async () => {
      const userId = await coach(5, {
        coachTrialUsedAt: new Date(Date.now() - 40 * DAY),
        coachTrialEndsAt: new Date(Date.now() - 10 * DAY),
      });
      const { token } = await joinLinks.getOrCreateLink(userId);
      await joinLinks.accept((await athlete()).userId, token);
      const [, event] = events.emit.mock.calls.find(
        ([slug]) => slug === SendEmailEvent.SLUG,
      )!;
      expect(event.payload.params.coach).toMatchObject({ freeDays: null });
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
      const userId = await coach(5, trialWithoutCard(START));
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
      const userId = await coach(5, trialWithoutCard(START));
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
      const userId = await coach(5, trialWithoutCard(START));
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

    it('writes five days before the first charge of a plan taken with days without one', async () => {
      const at = (days: number) => new Date(START.getTime() + days * DAY);
      const plan = {
        plan: 'COACH',
        status: 'trialing',
        provider: 'stripe',
        amountCents: 12000,
        billingInterval: 'year',
        trialEnd: at(30),
        coachTrialUsedAt: START,
      };
      const userId = await coach(6, plan);
      // Cancelled before the first charge: nothing will be charged
      await coach(6, { ...plan, cancelAtPeriodEnd: true });
      const { job, transport } = scheduler();

      expect(await job.sendFirstChargeReminders(at(20))).toBe(0);
      expect(await job.sendFirstChargeReminders(at(25.5))).toBe(1);
      expect(await job.sendFirstChargeReminders(at(26))).toBe(0);
      expect(await sentKinds(userId)).toEqual(['COACH_TRIAL_ENDING']);
      const [email] = transport.send.mock.calls.map(
        ([sent]) => sent as { subject: string; text: string },
      );
      expect(email.subject).toMatch(
        /^premier prélèvement de votre plan Coach le /,
      );
      expect(email.text).toMatch(/120\s€/);
      expect(email.text).toContain('résiliez en un clic');
      // The emails of the trial without a card are not for them
      expect(await job.sendEmails(at(26))).toBe(0);
    });

    it('does not write of a first charge two days away: the plan was just taken', async () => {
      await coach(6, {
        plan: 'COACH',
        status: 'trialing',
        provider: 'stripe',
        amountCents: 12000,
        billingInterval: 'year',
        trialEnd: new Date(START.getTime() + 1.5 * DAY),
        coachTrialUsedAt: START,
      });
      const { job } = scheduler();
      expect(await job.sendFirstChargeReminders(START)).toBe(0);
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
    it('starts no more: a first athlete gives the free plan, nothing else', async () => {
      const userId = await coach(0);
      await joinFirst(userId);
      expect((await row(userId)).coachToolsPreviewEndsAt).toBeNull();
      expect(await features.can(userId, 'coach-columns' as never)).toBe(false);
      expect(
        (await subscriptions.coachingOf(await row(userId)))?.trial.status,
      ).toBe('available');
    });

    it('runs to its end for those who had it, without the trial athletes', async () => {
      const userId = await coach(0, {
        coachToolsPreviewEndsAt: new Date(Date.now() + 5 * DAY),
      });
      expect(await features.can(userId, 'coach-columns' as never)).toBe(true);
      expect(await subscriptions.getMaxAthletesForUser(userId)).toBe(5);
      await prisma.subscription.update({
        where: { userId },
        data: { coachToolsPreviewEndsAt: new Date(Date.now() - DAY) },
      });
      expect(await features.can(userId, 'coach-columns' as never)).toBe(false);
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
      // The free days were never used: the email tells of them
      expect(email.text).toContain(
        "rien n'est prélevé pendant les 30 premiers jours",
      );
    });
  });
});
