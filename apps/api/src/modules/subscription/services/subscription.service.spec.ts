import Stripe from 'stripe';

import { Prisma } from '@openathlete/database';
import { Offer } from '@openathlete/shared';

import {
  appleRenewalInfo,
  appleTransaction,
} from '../apple/apple-store.fixture';
import { StripeService } from './stripe.service';
import {
  SubscriptionService,
  appleSubscriptionFields,
  keepsEarlierRights,
  keepsFounder,
  planOfStripePrice,
} from './subscription.service';

function stripeSubscription(
  overrides: Partial<Stripe.Subscription> = {},
  priceId = 'price_year',
  recurring: 'month' | 'year' = 'year',
  unitAmount = 8000,
): Stripe.Subscription {
  return {
    id: 'sub_1',
    customer: 'cus_1',
    status: 'active',
    cancel_at_period_end: false,
    trial_end: null,
    items: {
      data: [
        {
          id: 'si_1',
          current_period_start: 1_790_000_000,
          current_period_end: 1_821_536_000,
          price: {
            id: priceId,
            unit_amount: unitAmount,
            currency: 'eur',
            recurring: { interval: recurring },
          },
        },
      ],
    },
    ...overrides,
  } as unknown as Stripe.Subscription;
}

function setup({
  billingEnabled = true,
  stored = null as Record<string, unknown> | null,
  coachedAthletes = 0,
} = {}) {
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue({ userId: 7 }) },
    subscription: {
      findUnique: jest.fn().mockResolvedValue(stored),
      findUniqueOrThrow: jest.fn().mockResolvedValue(stored),
      create: jest.fn(({ data }) =>
        Promise.resolve({ subscriptionId: 1, ...data }),
      ),
      update: jest.fn(({ data }) => Promise.resolve({ ...stored, ...data })),
      upsert: jest.fn(({ create }) => Promise.resolve(create)),
    },
    coachAthlete: { count: jest.fn().mockResolvedValue(coachedAthletes) },
    clubSubscription: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const stripe = {
    billingEnabled,
    getSubscription: jest.fn().mockResolvedValue(stripeSubscription()),
    getCustomer: jest
      .fn()
      .mockResolvedValue({ id: 'cus_1', metadata: { userId: '7' } }),
  };
  const service = new SubscriptionService(
    prisma as never,
    stripe as unknown as StripeService,
  );
  return { prisma, stripe, service };
}

describe('planOfStripePrice', () => {
  it('reads the plan from the lookup key of the price', () => {
    expect(planOfStripePrice('coach_1200_month')).toBe('COACH');
    expect(planOfStripePrice('coach_12000_year')).toBe('COACH');
    expect(planOfStripePrice('coach_pro_29000_year')).toBe('COACH_PRO');
    expect(planOfStripePrice('supporter_8000_year')).toBe('SUPPORTER');
  });

  it('takes a price without one of our keys for Supporter: the founders’ old prices', () => {
    expect(planOfStripePrice(null)).toBe('SUPPORTER');
    expect(planOfStripePrice(undefined)).toBe('SUPPORTER');
    expect(planOfStripePrice('coach_999_month')).toBe('SUPPORTER');
  });
});

describe('keepsEarlierRights', () => {
  const existing = {
    isFounder: true,
    legacyCoaching: true,
    stripeSubscriptionId: 'sub_1',
    appleOriginalTransactionId: null,
  };

  it('keeps both flags while the same subscription runs, even on another plan', () => {
    expect(
      keepsEarlierRights(existing, {
        status: 'active',
        stripeSubscriptionId: 'sub_1',
      }),
    ).toEqual({ isFounder: true, legacyCoaching: true });
    // Each flag on its own
    expect(
      keepsEarlierRights(
        { ...existing, isFounder: false },
        { status: 'active', stripeSubscriptionId: 'sub_1' },
      ),
    ).toEqual({ isFounder: false, legacyCoaching: true });
  });

  it('drops them when it ends, or when another subscription replaces it', () => {
    expect(
      keepsEarlierRights(existing, {
        status: 'canceled',
        stripeSubscriptionId: 'sub_1',
      }),
    ).toEqual({ isFounder: false, legacyCoaching: false });
    expect(
      keepsEarlierRights(existing, {
        status: 'active',
        stripeSubscriptionId: 'sub_2',
      }),
    ).toEqual({ isFounder: false, legacyCoaching: false });
    expect(keepsEarlierRights(null, { status: 'active' })).toEqual({
      isFounder: false,
      legacyCoaching: false,
    });
  });
});

describe('SubscriptionService', () => {
  describe('athletes a user may coach', () => {
    it('limits free accounts to five athletes', async () => {
      const { service } = setup({
        stored: { plan: 'FREE', status: 'active' },
        coachedAthletes: 5,
      });

      await expect(service.getMaxAthletesForUser(7)).resolves.toBe(5);
      await expect(service.canAddAthlete(7)).resolves.toBe(false);
    });

    it('keeps a Supporter at the free limit: coaching more is what Coach sells', async () => {
      const { service } = setup({
        stored: { plan: 'SUPPORTER', status: 'active' },
        coachedAthletes: 5,
      });

      await expect(service.getMaxAthletesForUser(7)).resolves.toBe(5);
      await expect(service.canAddAthlete(7)).resolves.toBe(false);
    });

    it('lets a Coach have fifteen athletes, and a Coach Pro any number', async () => {
      const coach = setup({
        stored: { plan: 'COACH', status: 'active' },
        coachedAthletes: 14,
      }).service;
      await expect(coach.getMaxAthletesForUser(7)).resolves.toBe(15);
      await expect(coach.canAddAthlete(7)).resolves.toBe(true);
      await expect(
        setup({
          stored: { plan: 'COACH', status: 'active' },
          coachedAthletes: 15,
        }).service.canAddAthlete(7),
      ).resolves.toBe(false);

      const pro = setup({
        stored: { plan: 'COACH_PRO', status: 'active' },
        coachedAthletes: 80,
      }).service;
      await expect(pro.getMaxAthletesForUser(7)).resolves.toBeNull();
      await expect(pro.canAddAthlete(7)).resolves.toBe(true);
    });

    it('keeps unlimited athletes for whoever subscribed before Coach went on sale', async () => {
      const { service } = setup({
        stored: { plan: 'SUPPORTER', status: 'active', legacyCoaching: true },
        coachedAthletes: 40,
      });

      await expect(service.getMaxAthletesForUser(7)).resolves.toBeNull();
      await expect(service.canAddAthlete(7)).resolves.toBe(true);
    });

    it('takes those rights back when that subscription stops', async () => {
      const { service } = setup({
        stored: { plan: 'SUPPORTER', status: 'canceled', legacyCoaching: true },
      });

      await expect(service.getMaxAthletesForUser(7)).resolves.toBe(5);
    });

    it('gives a free account the Coach limit while its trial runs', async () => {
      const running = setup({
        stored: {
          plan: 'FREE',
          status: 'active',
          coachTrialEndsAt: new Date(Date.now() + 86_400_000),
        },
        coachedAthletes: 9,
      }).service;
      await expect(running.getMaxAthletesForUser(7)).resolves.toBe(15);
      await expect(running.canAddAthlete(7)).resolves.toBe(true);

      const over = setup({
        stored: {
          plan: 'FREE',
          status: 'active',
          coachTrialEndsAt: new Date(Date.now() - 86_400_000),
        },
        coachedAthletes: 9,
      }).service;
      await expect(over.getMaxAthletesForUser(7)).resolves.toBe(5);
      // What is linked stays; only a new athlete is refused
      await expect(over.canAddAthlete(7)).resolves.toBe(false);
    });

    it('falls back to the free limit when a payment fails', async () => {
      const { service } = setup({
        stored: { plan: 'SUPPORTER', status: 'past_due' },
      });

      await expect(service.getMaxAthletesForUser(7)).resolves.toBe(5);
    });

    it('keeps unlimited athletes for founders', async () => {
      const { service } = setup({
        stored: { plan: 'SUPPORTER', status: 'active', isFounder: true },
        coachedAthletes: 8,
      });

      await expect(service.getMaxAthletesForUser(7)).resolves.toBeNull();
      await expect(service.offerForUser(7)).resolves.toEqual({
        offer: Offer.SUPPORTER,
        isFounder: true,
      });
    });

    it('limits nobody on an instance without billing', async () => {
      const { service } = setup({
        billingEnabled: false,
        stored: { plan: 'FREE', status: 'active' },
        coachedAthletes: 30,
      });

      await expect(service.canAddAthlete(7)).resolves.toBe(true);
    });
  });

  describe('getOrCreateSubscription', () => {
    it('creates a free subscription for a new account', async () => {
      const { prisma, service } = setup();

      await expect(service.getOrCreateSubscription(7)).resolves.toMatchObject({
        userId: 7,
        plan: 'FREE',
      });
      expect(prisma.subscription.create).toHaveBeenCalledTimes(1);
    });

    it('returns the subscription another request created at the same time', async () => {
      const { prisma, service } = setup();
      const created = { subscriptionId: 2, userId: 7, plan: 'FREE' };
      prisma.subscription.create.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );
      prisma.subscription.findUniqueOrThrow.mockResolvedValueOnce(created);

      await expect(service.getOrCreateSubscription(7)).resolves.toBe(created);
    });

    it('still fails on other database errors', async () => {
      const { prisma, service } = setup();
      prisma.subscription.create.mockRejectedValueOnce(new Error('down'));

      await expect(service.getOrCreateSubscription(7)).rejects.toThrow('down');
    });
  });

  it('gives AI on the instance keys to active Supporters only', async () => {
    const supporter = setup({
      stored: { plan: 'SUPPORTER', status: 'active' },
    });
    const free = setup({ stored: { plan: 'FREE', status: 'active' } });
    const canceled = setup({
      stored: { plan: 'SUPPORTER', status: 'canceled' },
    });

    await expect(supporter.service.hasAIFeaturesAccess(7)).resolves.toBe(true);
    await expect(free.service.hasAIFeaturesAccess(7)).resolves.toBe(false);
    await expect(canceled.service.hasAIFeaturesAccess(7)).resolves.toBe(false);
  });

  describe('Stripe subscriptions', () => {
    it('records a checkout as a yearly Supporter subscription', async () => {
      const { prisma, service } = setup();

      await service.createSubscriptionFromCheckout(7, 'cus_1', 'sub_1');

      expect(prisma.subscription.upsert).toHaveBeenCalledWith({
        where: { userId: 7 },
        create: expect.objectContaining({
          userId: 7,
          plan: 'SUPPORTER',
          billingInterval: 'year',
          status: 'active',
          stripeCustomerId: 'cus_1',
          stripeSubscriptionId: 'sub_1',
          amountCents: 8000,
          currency: 'eur',
          isFounder: false,
          currentPeriodStart: new Date(1_790_000_000 * 1000),
          currentPeriodEnd: new Date(1_821_536_000 * 1000),
        }),
        update: expect.objectContaining({ plan: 'SUPPORTER' }),
      });
    });

    it('follows interval changes and cancellations from webhooks', async () => {
      const { prisma, service } = setup({
        stored: { subscriptionId: 3, plan: 'SUPPORTER' },
      });

      await service.updateSubscriptionFromWebhook(
        stripeSubscription(
          { status: 'active', cancel_at_period_end: true },
          'price_month',
          'month',
        ),
      );

      expect(prisma.subscription.update).toHaveBeenCalledWith({
        where: { subscriptionId: 3 },
        data: expect.objectContaining({
          billingInterval: 'month',
          cancelAtPeriodEnd: true,
          amountCents: 8000,
        }),
      });
    });

    it("keeps a founder's old price and status through renewals", async () => {
      const { prisma, service } = setup({
        stored: {
          subscriptionId: 3,
          plan: 'SUPPORTER',
          isFounder: true,
          stripeSubscriptionId: 'sub_1',
        },
      });

      await service.updateSubscriptionFromWebhook(
        stripeSubscription({}, 'price_founder', 'month', 599),
      );

      expect(prisma.subscription.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            billingInterval: 'month',
            amountCents: 599,
            isFounder: true,
          }),
        }),
      );
    });

    it('moves to the plan of the new price, and keeps what the subscription had', async () => {
      const { prisma, service } = setup({
        stored: {
          subscriptionId: 3,
          plan: 'SUPPORTER',
          legacyCoaching: true,
          stripeSubscriptionId: 'sub_1',
        },
      });
      const coach = {
        id: 'si_1',
        current_period_start: 1_790_000_000,
        current_period_end: 1_821_536_000,
        price: {
          id: 'price_coach',
          lookup_key: 'coach_12000_year',
          unit_amount: 12000,
          currency: 'eur',
          recurring: { interval: 'year' },
        },
      };

      await service.updateSubscriptionFromWebhook(
        stripeSubscription({
          items: { data: [coach] },
        } as unknown as Partial<Stripe.Subscription>),
      );

      expect(prisma.subscription.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            plan: 'COACH',
            amountCents: 12000,
            // Rights never go down: the earlier ones outlive the change
            legacyCoaching: true,
          }),
        }),
      );
    });

    it('ends founder status with the subscription', async () => {
      const { prisma, service } = setup({
        stored: {
          subscriptionId: 3,
          plan: 'SUPPORTER',
          isFounder: true,
          stripeSubscriptionId: 'sub_1',
        },
      });

      await service.updateSubscriptionFromWebhook(
        stripeSubscription({ status: 'canceled' }),
      );

      expect(prisma.subscription.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ isFounder: false }),
        }),
      );
    });

    it('creates the subscription when the webhook comes before checkout', async () => {
      const { prisma, service } = setup();

      await service.updateSubscriptionFromWebhook(stripeSubscription());

      expect(prisma.subscription.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 7 },
          create: expect.objectContaining({ stripeSubscriptionId: 'sub_1' }),
        }),
      );
    });
  });
});

describe('keepsFounder', () => {
  const founder = {
    isFounder: true,
    stripeSubscriptionId: 'sub_1',
    appleOriginalTransactionId: null,
  };

  it('keeps it while the same subscription runs, past due included', () => {
    expect(
      keepsFounder(founder, {
        status: 'active',
        stripeSubscriptionId: 'sub_1',
      }),
    ).toBe(true);
    expect(keepsFounder(founder, { status: 'past_due' })).toBe(true);
  });

  it('loses it on a new subscription, at the new prices', () => {
    expect(
      keepsFounder(founder, {
        status: 'active',
        stripeSubscriptionId: 'sub_2',
      }),
    ).toBe(false);
    expect(
      keepsFounder(
        {
          ...founder,
          stripeSubscriptionId: null,
          appleOriginalTransactionId: '1',
        },
        { status: 'active', appleOriginalTransactionId: '2' },
      ),
    ).toBe(false);
  });

  it('loses it once the subscription ended', () => {
    expect(keepsFounder(founder, { status: 'canceled' })).toBe(false);
  });

  it('never makes anyone a founder', () => {
    expect(keepsFounder(null, { status: 'active' })).toBe(false);
    expect(
      keepsFounder({ ...founder, isFounder: false }, { status: 'active' }),
    ).toBe(false);
  });
});

describe('linkAppleTransaction', () => {
  it('leaves a refunded purchase alone when the app sends it again', async () => {
    const transaction = appleTransaction();
    const stored = {
      subscriptionId: 1,
      userId: 7,
      plan: 'SUPPORTER',
      provider: 'apple',
      status: 'canceled',
      appleRefundedPurchaseAt: new Date(transaction.purchaseDate),
    };
    const { service, prisma } = setup({ stored });

    await expect(
      service.linkAppleTransaction(7, transaction as never),
    ).resolves.toBe(stored);
    expect(prisma.subscription.update).not.toHaveBeenCalled();
  });
});

describe('appleSubscriptionFields', () => {
  const now = new Date('2026-10-08T12:00:00Z');
  const at = (iso: string) => new Date(iso).getTime();
  const transaction = (overrides: Record<string, unknown> = {}) =>
    appleTransaction({
      purchaseDate: at('2026-10-01T12:00:00Z'),
      expiresDate: at('2026-11-01T12:00:00Z'),
      ...overrides,
    }) as never;

  it('gives access until the paid period ends', () => {
    expect(appleSubscriptionFields(transaction(), null, now)).toMatchObject({
      plan: 'SUPPORTER',
      provider: 'apple',
      billingInterval: 'month',
      status: 'active',
      currentPeriodStart: new Date('2026-10-01T12:00:00Z'),
      currentPeriodEnd: new Date('2026-11-01T12:00:00Z'),
      appleOriginalTransactionId: '2000000000000001',
    });
  });

  it('reads the yearly product as the lowest tier', () => {
    const fields = appleSubscriptionFields(
      transaction({ productId: 'org.openathlete.supporter.yearly' }),
      null,
      now,
    );
    expect(fields).toMatchObject({
      billingInterval: 'year',
      amountCents: 5000,
    });
  });

  it('reads the tier of a tiered product', () => {
    const fields = appleSubscriptionFields(
      transaction({ productId: 'org.openathlete.supporter.monthly.800' }),
      null,
      now,
    );
    expect(fields).toMatchObject({
      billingInterval: 'month',
      amountCents: 800,
      currency: 'eur',
    });
  });

  it('ends access once the period is over', () => {
    const fields = appleSubscriptionFields(
      transaction({ expiresDate: at('2026-10-07T12:00:00Z') }),
      null,
      now,
    );
    expect(fields.status).toBe('canceled');
  });

  it("keeps access through Apple's billing grace period", () => {
    const fields = appleSubscriptionFields(
      transaction({ expiresDate: at('2026-10-07T12:00:00Z') }),
      appleRenewalInfo({
        gracePeriodExpiresDate: at('2026-10-14T12:00:00Z'),
      }) as never,
      now,
    );
    expect(fields).toMatchObject({
      status: 'active',
      currentPeriodEnd: new Date('2026-10-14T12:00:00Z'),
    });
  });

  it('ends access at once after a refund', () => {
    const fields = appleSubscriptionFields(
      transaction({ revocationDate: at('2026-10-05T12:00:00Z') }),
      null,
      now,
    );
    expect(fields.status).toBe('canceled');
  });

  it('reads whether the subscription renews from the renewal info only', () => {
    expect(
      appleSubscriptionFields(transaction(), null, now),
    ).not.toHaveProperty('cancelAtPeriodEnd');
    const off = appleRenewalInfo({ autoRenewStatus: 0 }) as never;
    expect(appleSubscriptionFields(transaction(), off, now)).toMatchObject({
      cancelAtPeriodEnd: true,
    });
  });

  it('refuses products that are not the Supporter subscription', () => {
    expect(() =>
      appleSubscriptionFields(
        transaction({ productId: 'org.openathlete.other' }),
        null,
        now,
      ),
    ).toThrow('UNKNOWN_APPLE_PRODUCT');
  });
});
