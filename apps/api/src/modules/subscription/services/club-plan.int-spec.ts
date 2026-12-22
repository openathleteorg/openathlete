import Stripe from 'stripe';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

import { ClubRole } from '@openathlete/database';

import { SendEmailEvent } from 'src/events';
import { AccountDeletionService } from 'src/modules/auth/services/account-deletion.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { ClubPlanService } from './club-plan.service';
import { FeatureAccessService } from './feature-access.service';
import { StripeService } from './stripe.service';
import { SubscriptionService } from './subscription.service';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );
}

const YEAR = 365 * 24 * 60 * 60;
const nowSeconds = () => Math.floor(Date.now() / 1000);

/** A Club subscription as Stripe sends it */
function stripeSubscription(
  clubId: number | string,
  over: Partial<{
    id: string;
    status: string;
    customer: string;
    cancel_at_period_end: boolean;
    periodEnd: number;
    metadata: Record<string, string>;
    lookupKey: string;
    interval: string;
    startDate: number;
    cancelAt: number;
  }> = {},
) {
  // One reading of the clock per subscription: three reads straddling a
  // second boundary gave a start and a period that disagreed.
  const now = nowSeconds();
  return {
    id: over.id ?? 'sub_club',
    status: over.status ?? 'active',
    customer: over.customer ?? 'cus_club',
    cancel_at_period_end: over.cancel_at_period_end ?? false,
    cancel_at: over.cancelAt ?? null,
    start_date: over.startDate ?? now,
    trial_end: null,
    metadata: over.metadata ?? { kind: 'club_plan', club_id: String(clubId) },
    items: {
      data: [
        {
          current_period_start: now,
          current_period_end: over.periodEnd ?? now + YEAR,
          price: {
            lookup_key: over.lookupKey ?? 'club_15000_year',
            unit_amount: 15000,
            currency: 'eur',
            recurring: { interval: over.interval ?? 'year' },
          },
        },
      ],
    },
  } as unknown as Stripe.Subscription;
}

describe("A club's Club plan (PostgreSQL)", () => {
  let prisma: PrismaService;
  let plans: ClubPlanService;
  let features: FeatureAccessService;
  let seq = 0;
  let emitted: SendEmailEvent<'subscription-confirmation'>[];
  let sent: [number, string, Record<string, unknown>][];
  let subscriptions: SubscriptionService;

  const stripe = {
    billingEnabled: true,
    termsAtCheckout: false,
    sellsClubPlan: true,
    sellsOrganisation: false,
    clubPlanPriceId: jest.fn(),
    getOrCreateClubCustomer: jest.fn(),
    createClubCheckoutSession: jest.fn(),
    createCustomerPortalSession: jest.fn(),
    clubPortalConfigurationId: jest.fn(),
    cancelSubscriptionAtPeriodEnd: jest.fn(),
    cancelSubscriptionAt: jest.fn(),
    organisationPriceId: jest.fn(),
    changeClubPlanPrice: jest.fn(),
    resumeSubscription: jest.fn(),
    cancelSubscriptionNow: jest.fn(),
    updateClubCustomer: jest.fn(),
    getSubscription: jest.fn(),
    recordTermsAcceptance: jest.fn(),
  };

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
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
    jest.resetAllMocks();
    stripe.billingEnabled = true;
    stripe.termsAtCheckout = false;
    stripe.sellsClubPlan = true;
    stripe.clubPlanPriceId.mockResolvedValue('price_club');
    stripe.getOrCreateClubCustomer.mockResolvedValue('cus_club');
    stripe.createClubCheckoutSession.mockResolvedValue({
      id: 'cs_club',
      url: 'https://checkout.stripe.test/club',
    });
    emitted = [];
    sent = [];
    subscriptions = new SubscriptionService(prisma, stripe as never);
    plans = new ClubPlanService(
      prisma,
      stripe as unknown as StripeService,
      subscriptions,
      { get: () => 'https://app.example/' } as never,
      {
        emit: (
          _slug: string,
          event: SendEmailEvent<'subscription-confirmation'>,
        ) => emitted.push(event),
      } as never,
      {
        send: (
          userId: number,
          event: string,
          properties: Record<string, unknown>,
        ) => {
          sent.push([userId, event, properties]);
        },
      } as never,
    );
    features = new FeatureAccessService(
      subscriptions,
      stripe as unknown as StripeService,
      prisma,
      { get: () => undefined } as never,
    );
  });

  const user = (name: string) =>
    prisma.user.create({
      data: {
        email: `${name}-${++seq}@example.com`,
        password: 'x',
        firstName: name,
        lastName: 'T',
        language: 'FR',
      },
    });

  /** A club with its owner, and the members asked for */
  const club = async (
    members: Partial<Record<'admin' | 'coach', boolean>> = {},
  ) => {
    const owner = await user('owner');
    const created = await prisma.club.create({
      data: {
        name: 'Lakeside Runners',
        members: { create: { userId: owner.userId, role: ClubRole.OWNER } },
      },
    });
    const add = async (name: string, role: ClubRole) => {
      const member = await user(name);
      await prisma.clubMember.create({
        data: { clubId: created.clubId, userId: member.userId, role },
      });
      return member;
    };
    return {
      clubId: created.clubId,
      owner,
      admin: members.admin ? await add('admin', ClubRole.ADMIN) : null,
      coach: members.coach ? await add('coach', ClubRole.COACH) : null,
    };
  };

  const CHECKOUT = {
    acceptTerms: true as const,
    successUrl: 'https://app.example/ok',
    cancelUrl: 'https://app.example/back',
  };

  const row = (clubId: number) =>
    prisma.clubSubscription.findUnique({ where: { clubId } });

  describe('the payment page', () => {
    it('is the owner’s to open, for their club, once they accept the terms', async () => {
      const { clubId, owner, coach } = await club({ coach: true });
      const outsider = await user('outsider');

      await expect(
        plans.checkout(outsider.userId, clubId, CHECKOUT),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        plans.checkout(coach!.userId, clubId, CHECKOUT),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        plans.checkout(owner.userId, clubId, {
          ...CHECKOUT,
          acceptTerms: undefined,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(stripe.getOrCreateClubCustomer).not.toHaveBeenCalled();

      await expect(
        plans.checkout(owner.userId, clubId, CHECKOUT),
      ).resolves.toEqual({ url: 'https://checkout.stripe.test/club' });
      // The association is the customer, with the owner's address
      expect(stripe.getOrCreateClubCustomer).toHaveBeenCalledWith({
        clubId,
        name: 'Lakeside Runners',
        stripeCustomerId: undefined,
        email: owner.email,
      });
      expect(stripe.createClubCheckoutSession).toHaveBeenCalledWith(
        clubId,
        'cus_club',
        'price_club',
        owner.userId,
        CHECKOUT.successUrl,
        CHECKOUT.cancelUrl,
        'FR',
        // The Club plan, no Organisation tier
        undefined,
      );
      expect(sent).toEqual([
        [
          owner.userId,
          'club_plan_checkout_started',
          { club_id: clubId, amount_cents: 15000 },
        ],
      ]);
      // Nothing is saved before Stripe says the club paid
      expect(await row(clubId)).toBeNull();
    });

    it('lets the payment page ask for the terms when it does', async () => {
      const { clubId, owner } = await club();
      stripe.termsAtCheckout = true;
      await expect(
        plans.checkout(owner.userId, clubId, {
          ...CHECKOUT,
          acceptTerms: undefined,
        }),
      ).resolves.toEqual({ url: 'https://checkout.stripe.test/club' });
    });

    it('creates nothing in Stripe until Stripe has the price', async () => {
      const { clubId, owner } = await club();
      stripe.clubPlanPriceId.mockRejectedValue(
        new ServiceUnavailableException('CLUB_PLAN_UNAVAILABLE'),
      );
      await expect(
        plans.checkout(owner.userId, clubId, CHECKOUT),
      ).rejects.toThrow('CLUB_PLAN_UNAVAILABLE');
      expect(stripe.getOrCreateClubCustomer).not.toHaveBeenCalled();
    });

    it('is closed on an instance that sells nothing', async () => {
      const { clubId, owner } = await club();
      stripe.billingEnabled = false;
      await expect(
        plans.checkout(owner.userId, clubId, CHECKOUT),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(await plans.billingOf(clubId, ClubRole.OWNER)).toBeNull();
    });

    it('refuses a club that already has the plan, paid online or by transfer', async () => {
      const online = await club();
      await plans.saveFromStripe(stripeSubscription(online.clubId));
      await expect(
        plans.checkout(online.owner.userId, online.clubId, CHECKOUT),
      ).rejects.toBeInstanceOf(ConflictException);

      // Granted by hand after a bank transfer
      const byTransfer = await club();
      await prisma.clubSubscription.create({
        data: {
          clubId: byTransfer.clubId,
          currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
        },
      });
      await expect(
        plans.checkout(byTransfer.owner.userId, byTransfer.clubId, CHECKOUT),
      ).rejects.toThrow('CLUB_PLAN_ACTIVE');
    });

    it('can be opened again once a plan has ended, for the same customer', async () => {
      const { clubId, owner } = await club();
      await plans.saveFromStripe(stripeSubscription(clubId));
      await plans.saveFromStripe(
        stripeSubscription(clubId, { status: 'canceled' }),
      );
      await plans.checkout(owner.userId, clubId, CHECKOUT);
      expect(stripe.getOrCreateClubCustomer).toHaveBeenCalledWith(
        expect.objectContaining({ stripeCustomerId: 'cus_club' }),
      );
    });
  });

  describe('what Stripe says', () => {
    const session = (clubId: number, userId: number, over: object = {}) =>
      ({
        id: 'cs_club',
        mode: 'subscription',
        customer: 'cus_club',
        subscription: 'sub_club',
        amount_total: 15000,
        currency: 'eur',
        metadata: {
          kind: 'club_plan',
          club_id: String(clubId),
          user_id: String(userId),
        },
        ...over,
      }) as unknown as Stripe.Checkout.Session;

    it('puts the club on the plan when the payment page is completed, and thanks its owner once', async () => {
      const { clubId, owner, coach } = await club({ coach: true });
      stripe.getSubscription.mockResolvedValue(stripeSubscription(clubId));
      expect(await features.clubPlan(clubId)).toBe('free');

      await plans.checkoutCompleted(
        session(clubId, owner.userId),
        'evt_1',
        nowSeconds(),
      );

      expect(await row(clubId)).toMatchObject({
        status: 'active',
        cancelAtPeriodEnd: false,
        stripeCustomerId: 'cus_club',
        stripeSubscriptionId: 'sub_club',
      });
      expect(await features.clubPlan(clubId)).toBe('club');
      // The plan is the club's: nobody became a subscriber
      expect(await prisma.subscription.count()).toBe(0);
      // And its staff has the coach tools, whatever the owner's own plan
      expect((await features.clubPerks(clubId)).coachTools).toBe(true);
      expect(coach).not.toBeNull();

      expect(emitted).toHaveLength(1);
      expect(emitted[0].payload).toMatchObject({
        type: 'subscription-confirmation',
        to: owner.email,
        params: {
          offer: 'CLUB',
          club_name: 'Lakeside Runners',
          athlete_limit: 150,
          amount_cents: 15000,
          interval: 'year',
          subscription_settings_url: `https://app.example/dashboard/settings?tab=clubs&club=${clubId}`,
        },
      });
      expect(sent.map(([userId, event]) => [userId, event])).toEqual([
        [owner.userId, 'club_plan_started'],
      ]);

      // Stripe tells of a session again when a bank debit settles
      await plans.checkoutCompleted(
        session(clubId, owner.userId),
        'evt_2',
        nowSeconds(),
      );
      expect(emitted).toHaveLength(1);
      expect(sent).toHaveLength(1);
      expect(stripe.recordTermsAcceptance).not.toHaveBeenCalled();
    });

    it('keeps the proof of the terms accepted on the payment page', async () => {
      const { clubId, owner } = await club();
      stripe.getSubscription.mockResolvedValue(stripeSubscription(clubId));
      const at = nowSeconds();
      await plans.checkoutCompleted(
        session(clubId, owner.userId, {
          consent: { terms_of_service: 'accepted' },
        }),
        'evt_1',
        at,
      );
      expect(stripe.recordTermsAcceptance).toHaveBeenCalledWith(
        'sub_club',
        new Date(at * 1000),
      );
    });

    it('follows the plan: renewed, set to end, unpaid, ended', async () => {
      const { clubId, owner } = await club();
      await plans.saveFromStripe(stripeSubscription(clubId));
      const owned = () => plans.billingOf(clubId, ClubRole.OWNER);

      const renewed = nowSeconds() + 2 * YEAR;
      await plans.subscriptionChanged(
        stripeSubscription(clubId, { periodEnd: renewed }),
        'evt_1',
      );
      expect(await owned()).toEqual({
        purchasable: true,
        online: true,
        currentPeriodEnd: new Date(renewed * 1000),
        cancelAtPeriodEnd: false,
        pastDue: false,
        organisationPurchasable: false,
        commitmentEndsAt: null,
        flexibleFrom: null,
        organisationBilling: null,
        currency: null,
      });

      await plans.subscriptionChanged(
        stripeSubscription(clubId, { cancel_at_period_end: true }),
        'evt_2',
      );
      expect(await owned()).toMatchObject({ cancelAtPeriodEnd: true });
      expect(await features.clubPlan(clubId)).toBe('club');

      // A payment that failed: the plan waits, and is still Stripe's to fix
      await plans.subscriptionChanged(
        stripeSubscription(clubId, { status: 'past_due' }),
        'evt_3',
      );
      expect(await owned()).toMatchObject({ online: true, pastDue: true });
      expect(await features.clubPlan(clubId)).toBe('free');
      expect(sent.at(-1)?.slice(0, 2)).toEqual([
        owner.userId,
        'club_plan_ended',
      ]);

      await plans.subscriptionChanged(
        stripeSubscription(clubId, { status: 'canceled' }),
        'evt_4',
      );
      expect(await owned()).toEqual({
        purchasable: true,
        online: false,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        pastDue: false,
        organisationPurchasable: false,
        commitmentEndsAt: null,
        flexibleFrom: null,
        organisationBilling: null,
        currency: null,
      });
      // The club and its members are untouched
      expect(await prisma.clubMember.count({ where: { clubId } })).toBe(1);
    });

    it('recognises a plan of a club, by its mark or because it is saved', async () => {
      const { clubId } = await club();
      await plans.saveFromStripe(stripeSubscription(clubId));
      expect(await plans.isClubPlan(stripeSubscription(clubId))).toBe(true);
      // Saved, even with its metadata edited away in the Dashboard
      expect(
        await plans.isClubPlan(stripeSubscription(clubId, { metadata: {} })),
      ).toBe(true);
      // A user's own subscription
      expect(
        await plans.isClubPlan(
          stripeSubscription(clubId, { id: 'sub_user', metadata: {} }),
        ),
      ).toBe(false);
    });

    it('does not let late news of an earlier plan end the one that runs', async () => {
      const { clubId } = await club();
      await plans.saveFromStripe(stripeSubscription(clubId, { id: 'sub_new' }));
      const result = await plans.saveFromStripe(
        stripeSubscription(clubId, { id: 'sub_old', status: 'canceled' }),
      );
      expect(result).toEqual({ clubId, started: false, ended: false });
      expect(await row(clubId)).toMatchObject({
        status: 'active',
        stripeSubscriptionId: 'sub_new',
      });
    });

    it('ignores a plan whose club is gone, or that names none', async () => {
      await expect(
        plans.saveFromStripe(stripeSubscription(4242)),
      ).resolves.toBeNull();
      await expect(
        plans.saveFromStripe(stripeSubscription('probe')),
      ).resolves.toBeNull();
      expect(await prisma.clubSubscription.count()).toBe(0);
    });
  });

  describe('managing the plan', () => {
    it('is the owner’s alone, and null for everyone else', async () => {
      const { clubId, coach } = await club({ coach: true });
      await plans.saveFromStripe(stripeSubscription(clubId));
      expect(await plans.billingOf(clubId, ClubRole.COACH)).toBeNull();
      expect(await plans.billingOf(clubId, ClubRole.ADMIN)).toBeNull();
      await expect(plans.cancel(coach!.userId, clubId)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      await expect(
        plans.portal(coach!.userId, clubId, 'https://app.example'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(stripe.cancelSubscriptionAtPeriodEnd).not.toHaveBeenCalled();
    });

    it('stops and resumes the renewal in Stripe, and opens its pages', async () => {
      const { clubId, owner } = await club();
      await plans.saveFromStripe(stripeSubscription(clubId));

      stripe.cancelSubscriptionAtPeriodEnd.mockResolvedValue(
        stripeSubscription(clubId, { cancel_at_period_end: true }),
      );
      await plans.cancel(owner.userId, clubId);
      expect(stripe.cancelSubscriptionAtPeriodEnd).toHaveBeenCalledWith(
        'sub_club',
      );
      expect(await row(clubId)).toMatchObject({ cancelAtPeriodEnd: true });

      stripe.resumeSubscription.mockResolvedValue(stripeSubscription(clubId));
      await plans.resume(owner.userId, clubId);
      expect(await row(clubId)).toMatchObject({ cancelAtPeriodEnd: false });

      stripe.createCustomerPortalSession.mockResolvedValue({
        url: 'https://billing.stripe.test/p',
      });
      stripe.clubPortalConfigurationId.mockResolvedValue('bpc_club');
      await expect(
        plans.portal(owner.userId, clubId, 'https://app.example/club'),
      ).resolves.toEqual({ url: 'https://billing.stripe.test/p' });
      // The club plans' portal: no cancelling nor changing tier there
      expect(stripe.createCustomerPortalSession).toHaveBeenCalledWith(
        'cus_club',
        'https://app.example/club',
        'bpc_club',
      );
    });

    it('has nothing to manage for a club that never paid online', async () => {
      const { clubId, owner } = await club();
      await expect(plans.cancel(owner.userId, clubId)).rejects.toThrow(
        'NO_CLUB_PLAN',
      );
      await expect(
        plans.portal(owner.userId, clubId, 'https://app.example'),
      ).rejects.toThrow('NO_CLUB_PLAN');
      // Granted by hand: shown, with nothing to cancel
      await prisma.clubSubscription.create({
        data: { clubId, currentPeriodEnd: new Date(Date.now() + 86_400_000) },
      });
      expect(await plans.billingOf(clubId, ClubRole.OWNER)).toMatchObject({
        online: false,
        currentPeriodEnd: expect.any(Date),
      });
      await expect(plans.cancel(owner.userId, clubId)).rejects.toThrow(
        'NO_CLUB_PLAN',
      );
    });
  });

  describe('when the club or its owner goes', () => {
    it('stops billing a club before it is deleted, and only a plan Stripe runs', async () => {
      const paying = await club();
      await plans.saveFromStripe(stripeSubscription(paying.clubId));
      await plans.stopBilling(paying.clubId);
      expect(stripe.cancelSubscriptionNow).toHaveBeenCalledWith('sub_club');

      stripe.cancelSubscriptionNow.mockClear();
      const free = await club();
      await plans.stopBilling(free.clubId);
      const ended = await club();
      await plans.saveFromStripe(
        stripeSubscription(ended.clubId, { id: 'sub_e', status: 'canceled' }),
      );
      await plans.stopBilling(ended.clubId);
      expect(stripe.cancelSubscriptionNow).not.toHaveBeenCalled();
    });

    it('keeps the club when Stripe cannot stop its plan', async () => {
      const { clubId } = await club();
      await plans.saveFromStripe(stripeSubscription(clubId));
      stripe.cancelSubscriptionNow.mockRejectedValue(new Error('Stripe down'));
      await expect(plans.stopBilling(clubId)).rejects.toThrow('Stripe down');
    });

    const deletion = () =>
      new AccountDeletionService(prisma, stripe as unknown as StripeService);

    it('ends the plan of a club that goes with its owner’s account', async () => {
      const { clubId, owner } = await club({ coach: true });
      await plans.saveFromStripe(stripeSubscription(clubId));

      await deletion().deleteAccount(owner.userId);

      expect(stripe.cancelSubscriptionNow).toHaveBeenCalledWith('sub_club');
      expect(await prisma.club.count()).toBe(0);
      expect(await prisma.clubSubscription.count()).toBe(0);
    });

    it('keeps the account when Stripe cannot end that plan', async () => {
      const { clubId, owner } = await club();
      await plans.saveFromStripe(stripeSubscription(clubId));
      stripe.cancelSubscriptionNow.mockRejectedValue(new Error('Stripe down'));
      await expect(deletion().deleteAccount(owner.userId)).rejects.toThrow(
        'Stripe down',
      );
      expect(await prisma.user.count()).toBe(1);
    });

    it('leaves its plan to a club that passes to an admin, with the invoices', async () => {
      const { clubId, owner, admin } = await club({ admin: true });
      await plans.saveFromStripe(stripeSubscription(clubId));

      await deletion().deleteAccount(owner.userId);

      expect(stripe.cancelSubscriptionNow).not.toHaveBeenCalled();
      expect(await row(clubId)).toMatchObject({ status: 'active' });
      expect(stripe.updateClubCustomer).toHaveBeenCalledWith('cus_club', {
        email: admin!.email,
      });
      expect(await features.clubPlan(clubId)).toBe('club');
    });

    it('sends the invoices to the new owner after a transfer', async () => {
      const { clubId, admin } = await club({ admin: true });
      await plans.saveFromStripe(stripeSubscription(clubId));
      await plans.ownerChanged(clubId, admin!.email);
      expect(stripe.updateClubCustomer).toHaveBeenCalledWith('cus_club', {
        email: admin!.email,
      });
      // A failure there never undoes the transfer
      stripe.updateClubCustomer.mockRejectedValue(new Error('Stripe down'));
      await expect(
        plans.ownerChanged(clubId, admin!.email),
      ).resolves.toBeUndefined();
    });
  });

  describe('Organisation', () => {
    const ORG = { kind: 'organisation' };

    /** Athlete members of the club, made straight in the database */
    const athletes = async (clubId: number, count: number) => {
      const made = [];
      for (let i = 0; i < count; i++) {
        const member = await prisma.user.create({
          data: {
            email: `athlete-${++seq}@example.com`,
            password: 'x',
            firstName: 'Athlete',
            lastName: String(i),
            athlete: { create: {} },
            clubMemberships: { create: { clubId, role: ClubRole.ATHLETE } },
          },
          select: { userId: true, athlete: { select: { athleteId: true } } },
        });
        made.push(member.athlete!.athleteId);
      }
      return made;
    };

    it('is saved from the price Stripe bills, with its tier and commitment', async () => {
      const { clubId } = await club();
      const start = nowSeconds() - 30 * 24 * 3600;
      await plans.saveFromStripe(
        stripeSubscription(clubId, {
          metadata: { ...ORG, club_id: String(clubId) },
          lookupKey: 'organisation_300_monthly',
          interval: 'month',
          startDate: start,
        }),
      );
      const saved = await row(clubId);
      expect(saved).toMatchObject({ offer: 'ORGANISATION', athleteLimit: 300 });
      // The first anniversary: what a cancellation waits for
      expect(saved!.commitmentEndsAt!.getTime()).toBe(
        new Date(start * 1000).setUTCMonth(
          new Date(start * 1000).getUTCMonth() + 12,
        ),
      );
      expect(await features.clubCapacity(clubId)).toMatchObject({
        plan: 'organisation',
        maxAthletes: 300,
        maxStaff: null,
      });
      expect(await features.clubPerks(clubId)).toMatchObject({
        coachTools: true,
      });

      // Paid by the year: committed to the end of the year paid for
      await plans.saveFromStripe(
        stripeSubscription(clubId, {
          lookupKey: 'organisation_600_yearly',
        }),
      );
      const yearly = (await row(clubId))!;
      expect(yearly).toMatchObject({ athleteLimit: 600, billing: 'yearly' });
      expect(yearly.commitmentEndsAt).toEqual(yearly.currentPeriodEnd);
    });

    describe('moving to monthly billing without commitment', () => {
      const MONTHLY = {
        lookupKey: 'organisation_150_monthly',
        interval: 'month',
      };
      const FLEXIBLE = {
        lookupKey: 'organisation_150_flexible',
        interval: 'month',
      };
      const change = (userId: number, clubId: number, over: object) =>
        plans.changeOrganisation(userId, clubId, {
          maxAthletes: 150,
          billing: 'flexible',
          acceptTerms: true,
          ...over,
        });

      it('waits for the end of the commitment, and says when', async () => {
        const { clubId, owner } = await club();
        await plans.saveFromStripe(stripeSubscription(clubId, MONTHLY));
        const { commitmentEndsAt } = (await row(clubId))!;

        await change(owner.userId, clubId, {});
        // Nothing billed differently yet
        expect(stripe.changeClubPlanPrice).not.toHaveBeenCalled();
        expect(await row(clubId)).toMatchObject({
          billing: 'monthly',
          commitmentEndsAt,
          flexibleFrom: commitmentEndsAt,
        });
        expect(await plans.billingOf(clubId, ClubRole.OWNER)).toMatchObject({
          commitmentEndsAt,
          flexibleFrom: commitmentEndsAt,
        });
        // Its commitment is not renewed: the next monthly invoices stay
        await plans.saveFromStripe(stripeSubscription(clubId, MONTHLY));
        expect(await row(clubId)).toMatchObject({
          flexibleFrom: commitmentEndsAt,
        });
      });

      it('changes the tier at once, and the billing at the end', async () => {
        const { clubId, owner } = await club();
        await plans.saveFromStripe(stripeSubscription(clubId, MONTHLY));
        const { commitmentEndsAt } = (await row(clubId))!;
        stripe.organisationPriceId.mockResolvedValue('price_300_monthly');
        stripe.changeClubPlanPrice.mockResolvedValue(
          stripeSubscription(clubId, {
            ...MONTHLY,
            lookupKey: 'organisation_300_monthly',
          }),
        );
        await change(owner.userId, clubId, { maxAthletes: 300 });
        expect(stripe.organisationPriceId).toHaveBeenCalledWith(300, 'monthly');
        expect(await row(clubId)).toMatchObject({
          athleteLimit: 300,
          billing: 'monthly',
          commitmentEndsAt,
          flexibleFrom: commitmentEndsAt,
        });
      });

      it('is immediate without a commitment running', async () => {
        const { clubId, owner } = await club();
        // The Club plan commits to nothing beyond its year
        await plans.saveFromStripe(stripeSubscription(clubId));
        stripe.organisationPriceId.mockResolvedValue('price_flexible');
        stripe.changeClubPlanPrice.mockResolvedValue(
          stripeSubscription(clubId, FLEXIBLE),
        );
        await change(owner.userId, clubId, {});
        expect(stripe.changeClubPlanPrice).toHaveBeenCalledWith(
          'sub_club',
          'price_flexible',
          true,
          { newPeriod: false },
        );
        expect(await row(clubId)).toMatchObject({
          billing: 'flexible',
          commitmentEndsAt: null,
          flexibleFrom: null,
        });
      });

      it('is replaced by another choice, which keeps or extends the commitment', async () => {
        const { clubId, owner } = await club();
        await plans.saveFromStripe(stripeSubscription(clubId, MONTHLY));
        const { commitmentEndsAt } = (await row(clubId))!;
        await change(owner.userId, clubId, {});

        // To yearly: the year paid for now is the commitment
        const yearEnd = nowSeconds() + 2 * YEAR;
        stripe.changeClubPlanPrice.mockResolvedValue(
          stripeSubscription(clubId, {
            lookupKey: 'organisation_150_yearly',
            periodEnd: yearEnd,
          }),
        );
        await change(owner.userId, clubId, { billing: 'yearly' });
        expect(await row(clubId)).toMatchObject({
          billing: 'yearly',
          flexibleFrom: null,
          commitmentEndsAt: new Date(yearEnd * 1000),
        });
        expect(yearEnd * 1000).toBeGreaterThan(commitmentEndsAt!.getTime());

        // Back to monthly: the year paid for still binds
        stripe.changeClubPlanPrice.mockResolvedValue(
          stripeSubscription(clubId, MONTHLY),
        );
        await change(owner.userId, clubId, { billing: 'monthly' });
        expect(await row(clubId)).toMatchObject({
          billing: 'monthly',
          commitmentEndsAt: new Date(yearEnd * 1000),
        });
      });

      it('commits for 12 months from the day a plan moves to monthly billing', async () => {
        const longAgo = nowSeconds() - 300 * 24 * 3600;
        // Started long ago, on the Club plan or without commitment
        for (const [id, before] of [
          ['sub_club', {}],
          ['sub_flexible', FLEXIBLE],
        ] as const) {
          const { clubId, owner } = await club();
          await plans.saveFromStripe(
            stripeSubscription(clubId, { ...before, id, startDate: longAgo }),
          );
          stripe.changeClubPlanPrice.mockReset();
          stripe.changeClubPlanPrice.mockImplementation(
            async (_id: string, _price: string, _terms: boolean, options) =>
              stripeSubscription(clubId, {
                ...MONTHLY,
                id,
                startDate: longAgo,
                metadata: {
                  kind: 'organisation',
                  club_id: String(clubId),
                  commitment_start: String(
                    Math.floor(options.commitmentStart.getTime() / 1000),
                  ),
                },
              }),
          );
          const before12 = new Date();
          await plans.changeOrganisation(owner.userId, clubId, {
            maxAthletes: 150,
            billing: 'monthly',
            acceptTerms: true,
          });
          const { commitmentStart } =
            stripe.changeClubPlanPrice.mock.calls[0][3];
          expect(commitmentStart.getTime()).toBeGreaterThanOrEqual(
            before12.getTime(),
          );
          const expected = new Date(
            Math.floor(commitmentStart.getTime() / 1000) * 1000,
          );
          expected.setUTCMonth(expected.getUTCMonth() + 12);
          expect((await row(clubId))!.commitmentEndsAt).toEqual(expected);
        }
      });

      it('takes back a switch asked for by choosing the committed billing again', async () => {
        const { clubId, owner } = await club();
        await plans.saveFromStripe(stripeSubscription(clubId, MONTHLY));
        await change(owner.userId, clubId, {});
        expect((await row(clubId))!.flexibleFrom).not.toBeNull();
        await change(owner.userId, clubId, { billing: 'monthly' });
        // Its price is unchanged: nothing billed
        expect(stripe.changeClubPlanPrice).not.toHaveBeenCalled();
        expect(await row(clubId)).toMatchObject({
          billing: 'monthly',
          flexibleFrom: null,
        });
      });

      describe('when the commitment ends', () => {
        const pending = async (endsInHours: number, id = 'sub_club') => {
          const { clubId } = await club();
          await plans.saveFromStripe(
            stripeSubscription(clubId, { ...MONTHLY, id }),
          );
          const flexibleFrom = new Date(Date.now() + endsInHours * 3600_000);
          await prisma.clubSubscription.update({
            where: { clubId },
            data: { commitmentEndsAt: flexibleFrom, flexibleFrom },
          });
          stripe.organisationPriceId.mockResolvedValue('price_flexible');
          return { clubId, flexibleFrom };
        };

        it('moves to the flexible price for the next period, without proration', async () => {
          const { clubId, flexibleFrom } = await pending(12);
          stripe.changeClubPlanPrice.mockResolvedValue(
            stripeSubscription(clubId, FLEXIBLE),
          );
          expect(await plans.applyFlexibleSwitches()).toBe(1);
          expect(stripe.organisationPriceId).toHaveBeenCalledWith(
            150,
            'flexible',
          );
          expect(stripe.changeClubPlanPrice).toHaveBeenCalledWith(
            'sub_club',
            'price_flexible',
            false,
            { prorate: false },
          );
          // Still committed until then: a cancellation waits for it
          expect(await row(clubId)).toMatchObject({
            billing: 'flexible',
            flexibleFrom: null,
            commitmentEndsAt: flexibleFrom,
          });
          expect(await plans.applyFlexibleSwitches()).toBe(0);
        });

        it('waits until the last day, and skips a plan set to stop', async () => {
          await pending(48, 'sub_later');
          const { clubId } = await pending(12);
          await prisma.clubSubscription.update({
            where: { clubId },
            data: { cancelAtPeriodEnd: true },
          });
          expect(await plans.applyFlexibleSwitches()).toBe(0);
          expect(stripe.changeClubPlanPrice).not.toHaveBeenCalled();
        });

        it('tries again when Stripe fails, and drops a commitment renewed meanwhile', async () => {
          const { clubId, flexibleFrom } = await pending(-2);
          stripe.changeClubPlanPrice.mockRejectedValueOnce(new Error('down'));
          expect(await plans.applyFlexibleSwitches()).toBe(0);
          expect(await row(clubId)).toMatchObject({ flexibleFrom });

          stripe.changeClubPlanPrice.mockResolvedValue(
            stripeSubscription(clubId, FLEXIBLE),
          );
          expect(await plans.applyFlexibleSwitches()).toBe(1);
          expect(await row(clubId)).toMatchObject({
            flexibleFrom: null,
            commitmentEndsAt: null,
          });
        });
      });
    });

    it('waits for the end of the commitment to stop', async () => {
      const { clubId, owner } = await club();
      await plans.saveFromStripe(
        stripeSubscription(clubId, {
          lookupKey: 'organisation_150_monthly',
          interval: 'month',
        }),
      );
      const { commitmentEndsAt } = (await row(clubId))!;
      const cancelAt = Math.floor(commitmentEndsAt!.getTime() / 1000);
      stripe.cancelSubscriptionAt.mockResolvedValue(
        stripeSubscription(clubId, {
          lookupKey: 'organisation_150_monthly',
          interval: 'month',
          cancelAt,
        }),
      );
      await plans.cancel(owner.userId, clubId);
      expect(stripe.cancelSubscriptionAt).toHaveBeenCalledWith(
        'sub_club',
        commitmentEndsAt,
      );
      expect(stripe.cancelSubscriptionAtPeriodEnd).not.toHaveBeenCalled();
      expect(await row(clubId)).toMatchObject({
        cancelAtPeriodEnd: true,
        currentPeriodEnd: new Date(cancelAt * 1000),
      });
    });

    it('keeps its commitment when Stripe is told to stop at a month end', async () => {
      const { clubId } = await club();
      const monthly = {
        lookupKey: 'organisation_150_monthly',
        interval: 'month',
      };
      await plans.saveFromStripe(stripeSubscription(clubId, monthly));
      const { commitmentEndsAt } = (await row(clubId))!;
      const cancelAt = Math.floor(commitmentEndsAt!.getTime() / 1000);
      const kept = stripeSubscription(clubId, { ...monthly, cancelAt });
      stripe.cancelSubscriptionAt.mockResolvedValue(kept);

      // Cancelled from Stripe's pages: the plan would end next month
      await plans.subscriptionChanged(
        stripeSubscription(clubId, {
          ...monthly,
          cancel_at_period_end: true,
          periodEnd: nowSeconds() + 30 * 24 * 3600,
        }),
        'evt_portal_cancel',
      );
      expect(stripe.cancelSubscriptionAt).toHaveBeenCalledTimes(1);
      expect(stripe.cancelSubscriptionAt).toHaveBeenCalledWith(
        'sub_club',
        commitmentEndsAt,
      );
      expect(await row(clubId)).toMatchObject({
        cancelAtPeriodEnd: true,
        currentPeriodEnd: new Date(cancelAt * 1000),
      });

      // The event of that change leaves it as it is
      await plans.subscriptionChanged(kept, 'evt_kept');
      expect(stripe.cancelSubscriptionAt).toHaveBeenCalledTimes(1);

      // Ended at once (a refund, the club deleted): nothing to keep
      await plans.subscriptionChanged(
        stripeSubscription(clubId, { ...monthly, status: 'canceled' }),
        'evt_ended',
      );
      expect(stripe.cancelSubscriptionAt).toHaveBeenCalledTimes(1);
    });

    it('leaves a plan without commitment stop at the end of its period', async () => {
      const { clubId } = await club();
      for (const over of [
        {},
        { lookupKey: 'organisation_150_yearly' },
      ] as const) {
        await plans.subscriptionChanged(
          stripeSubscription(clubId, { ...over, cancel_at_period_end: true }),
          'evt_cancel',
        );
        expect(await row(clubId)).toMatchObject({ cancelAtPeriodEnd: true });
      }
      expect(stripe.cancelSubscriptionAt).not.toHaveBeenCalled();
    });

    it('is bought at a tier that takes the club’s athletes', async () => {
      const { clubId, owner } = await club();
      await athletes(clubId, 2);
      stripe.organisationPriceId.mockResolvedValue('price_org');
      const organisation = {
        maxAthletes: 150,
        billing: 'yearly' as const,
        currency: 'usd' as const,
      };
      await plans.checkout(owner.userId, clubId, {
        ...CHECKOUT,
        organisation,
      });
      expect(stripe.organisationPriceId).toHaveBeenCalledWith(150, 'yearly');
      expect(stripe.createClubCheckoutSession).toHaveBeenCalledWith(
        clubId,
        'cus_club',
        'price_org',
        owner.userId,
        CHECKOUT.successUrl,
        CHECKOUT.cancelUrl,
        'FR',
        organisation,
      );
      await expect(
        plans.checkout(owner.userId, clubId, {
          ...CHECKOUT,
          organisation: { ...organisation, maxAthletes: 151 },
        }),
      ).rejects.toThrow('UNKNOWN_TIER');
    });

    it('moves a Club plan to the tier asked, never below the athletes', async () => {
      const { clubId, owner } = await club();
      await plans.saveFromStripe(stripeSubscription(clubId));
      await athletes(clubId, 3);
      stripe.organisationPriceId.mockResolvedValue('price_org_300');
      stripe.changeClubPlanPrice.mockResolvedValue(
        stripeSubscription(clubId, { lookupKey: 'organisation_300_yearly' }),
      );
      await plans.changeOrganisation(owner.userId, clubId, {
        maxAthletes: 300,
        billing: 'yearly',
        acceptTerms: true,
      });
      // A full year paid from today, the Club plan's unused part credited
      expect(stripe.changeClubPlanPrice).toHaveBeenCalledWith(
        'sub_club',
        'price_org_300',
        true,
        { newPeriod: true },
      );
      expect(await features.clubPlan(clubId)).toBe('organisation');

      await prisma.clubSubscription.update({
        where: { clubId },
        data: { athleteLimit: 2 },
      });
      // A full tier is refused one more athlete, with the next one proposed
      await expect(
        features.assertClubHasRoom(clubId, 'athlete'),
      ).rejects.toMatchObject({
        response: {
          code: 'CLUB_MEMBER_LIMIT_REACHED',
          limit: 2,
          nextTier: 150,
        },
      });
      // ...and everyone stays
      expect(
        await prisma.clubMember.count({
          where: { clubId, role: ClubRole.ATHLETE },
        }),
      ).toBe(3);
    });

    it('lets its coaches follow its athletes outside their own limit, while it runs', async () => {
      const { clubId, coach } = await club({ coach: true });
      const ids = await athletes(clubId, 7);
      // Five of the coach's own athletes: the free limit is reached
      const own = await athletes((await club()).clubId, 5);
      await prisma.coachAthlete.createMany({
        data: own.map((athleteId) => ({ userId: coach!.userId, athleteId })),
      });
      await prisma.subscription.create({
        data: {
          userId: coach!.userId,
          plan: 'FREE',
          coachTrialUsedAt: new Date('2026-01-01'),
        },
      });
      await plans.saveFromStripe(
        stripeSubscription(clubId, { lookupKey: 'organisation_150_yearly' }),
      );
      expect(await features.followCountsInLimit(clubId)).toBe(false);
      await prisma.coachAthlete.createMany({
        data: ids.map((athleteId) => ({
          userId: coach!.userId,
          athleteId,
          clubId,
        })),
      });
      expect(await subscriptions.coachedAthletes(coach!.userId)).toBe(5);

      // Ended: the follows are the coach's to count again, and a new one
      // of their own is refused
      await plans.saveFromStripe(
        stripeSubscription(clubId, {
          lookupKey: 'organisation_150_yearly',
          status: 'canceled',
        }),
      );
      expect(await features.followCountsInLimit(clubId)).toBe(true);
      expect(await subscriptions.coachedAthletes(coach!.userId)).toBe(12);
      await expect(
        subscriptions.admitAthlete(coach!.userId),
      ).rejects.toMatchObject({
        response: { code: 'ATHLETE_LIMIT_REACHED' },
      });
    });
  });
});
