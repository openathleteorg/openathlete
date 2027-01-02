import Stripe from 'stripe';

import { BillingInterval, Offer } from '@openathlete/shared';

import { StoreStillRenewsEvent } from 'src/events';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  appleRenewalInfo,
  appleTransaction,
} from '../apple/apple-store.fixture';
import { SubscriptionController } from '../controllers/subscription.controller';
import { coachProOnStripe } from './stripe-subscription.fixture';
import { SubscriptionService } from './subscription.service';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );
}

const DAY = 24 * 60 * 60 * 1000;
const transaction = (overrides: Record<string, unknown> = {}) =>
  appleTransaction(overrides) as never;

describe('SubscriptionService with App Store purchases (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: SubscriptionService;
  let userId: number;
  let otherUserId: number;
  const emit = jest.fn();
  /** What Stripe answers when asked again; null: as the event says */
  const getSubscription = jest.fn().mockResolvedValue(null);

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const stripe = {
      billingEnabled: true,
      intervalOfPrice: () => null,
      getSubscription,
    };
    service = new SubscriptionService(
      prisma,
      stripe as never,
      {
        emit,
      } as never,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    emit.mockClear();
    getSubscription.mockReset().mockResolvedValue(null);
    await prisma.$executeRawUnsafe(
      'TRUNCATE "user", subscription RESTART IDENTITY CASCADE',
    );
    const user = (email: string) =>
      prisma.user.create({
        data: { email, password: 'x', firstName: 'A', lastName: 'B' },
      });
    userId = (await user('supporter@example.com')).userId;
    otherUserId = (await user('other@example.com')).userId;
  });

  /** A purchase made in the iOS app by the given user */
  async function purchase(
    buyerId = userId,
    overrides: Record<string, unknown> = {},
  ) {
    const appAccountToken = await service.getOrCreateAppleAccountToken(buyerId);
    return service.linkAppleTransaction(
      buyerId,
      transaction({ appAccountToken, ...overrides }),
    );
  }

  it('gives one stable account token per user', async () => {
    const token = await service.getOrCreateAppleAccountToken(userId);
    expect(token).toMatch(/^[0-9a-f-]{36}$/);
    expect(await service.getOrCreateAppleAccountToken(userId)).toBe(token);
    expect(await service.getOrCreateAppleAccountToken(otherUserId)).not.toBe(
      token,
    );
  });

  it('makes the buyer a Supporter billed by the App Store', async () => {
    const subscription = await purchase();

    expect(subscription).toMatchObject({
      plan: 'SUPPORTER',
      provider: 'apple',
      status: 'active',
      appleOriginalTransactionId: '2000000000000001',
    });
    expect(await service.hasAIFeaturesAccess(userId)).toBe(true);
    // Supporter is the athlete's plan: coaching more is what Coach sells,
    // on the web. A subscription from before those plans keeps its rights
    expect(await service.getMaxAthletesForUser(userId)).toBe(5);
    await prisma.subscription.update({
      where: { userId },
      data: { legacyCoaching: true },
    });
    expect(await service.getMaxAthletesForUser(userId)).toBeNull();
    // ...through its renewals
    expect((await purchase()).legacyCoaching).toBe(true);
  });

  it("refuses a purchase made with another user's account token", async () => {
    const othersToken = await service.getOrCreateAppleAccountToken(otherUserId);
    await service.getOrCreateAppleAccountToken(userId);

    await expect(
      service.linkAppleTransaction(
        userId,
        transaction({ appAccountToken: othersToken }),
      ),
    ).rejects.toThrow('APPLE_PURCHASE_OF_ANOTHER_ACCOUNT');
  });

  it('refuses to restore a purchase another user already owns', async () => {
    await purchase(otherUserId);

    await expect(
      service.linkAppleTransaction(userId, transaction()),
    ).rejects.toThrow('APPLE_PURCHASE_OF_ANOTHER_ACCOUNT');
  });

  it('refuses an App Store purchase while a Stripe subscription runs', async () => {
    await prisma.subscription.create({
      data: {
        userId,
        plan: 'SUPPORTER',
        provider: 'stripe',
        status: 'active',
        stripeSubscriptionId: 'sub_1',
      },
    });

    await expect(purchase()).rejects.toThrow('ALREADY_SUPPORTER');
  });

  it('applies renewals, cancellations and refunds from notifications', async () => {
    await purchase();

    const renewed = await service.applyAppleNotification(
      transaction({ expiresDate: Date.now() + 59 * DAY }),
      appleRenewalInfo({ autoRenewStatus: 0 }) as never,
    );
    expect(renewed).toMatchObject({
      status: 'active',
      cancelAtPeriodEnd: true,
    });

    const refunded = await service.applyAppleNotification(
      transaction({ revocationDate: Date.now() }),
      null,
    );
    expect(refunded?.status).toBe('canceled');
    expect(await service.hasAIFeaturesAccess(userId)).toBe(false);
  });

  it('gives nothing back for a refunded purchase the app sends again', async () => {
    const bought = { purchaseDate: Date.now() - DAY };
    await purchase(userId, bought);
    await service.applyAppleNotification(
      transaction({ ...bought, revocationDate: Date.now() }),
      null,
    );

    expect((await purchase(userId, bought)).status).toBe('canceled');

    // Bought again since: a purchase of its own, which the old one leaves alone
    const again = { expiresDate: Date.now() + 10 * DAY };
    expect(
      (await purchase(userId, { purchaseDate: Date.now(), ...again })).status,
    ).toBe('active');
    expect((await purchase(userId, bought)).currentPeriodEnd).toEqual(
      new Date(again.expiresDate),
    );
  });

  it('gives a purchase back when Apple reverses its refund', async () => {
    const bought = { purchaseDate: Date.now() - DAY };
    await purchase(userId, bought);
    await service.applyAppleNotification(
      transaction({ ...bought, revocationDate: Date.now() }),
      null,
    );

    await service.applyAppleNotification(transaction(bought), null);

    expect((await purchase(userId, bought)).status).toBe('active');
  });

  it('keeps the latest period when an older notification arrives late', async () => {
    await purchase(userId, { expiresDate: Date.now() + 59 * DAY });

    const late = await service.applyAppleNotification(
      transaction({ expiresDate: Date.now() + 29 * DAY }),
      appleRenewalInfo({ autoRenewStatus: 0 }) as never,
    );

    expect(late?.currentPeriodEnd?.getTime()).toBeGreaterThan(
      Date.now() + 58 * DAY,
    );
    expect(late?.cancelAtPeriodEnd).toBe(true);
  });

  it('skips notifications for purchases no user recorded', async () => {
    await expect(
      service.applyAppleNotification(
        transaction({ originalTransactionId: '9' }),
        null,
      ),
    ).resolves.toBeNull();
  });

  it('finds a purchase by account token before the app recorded it', async () => {
    const appAccountToken = await service.getOrCreateAppleAccountToken(userId);

    const subscription = await service.applyAppleNotification(
      transaction({ appAccountToken }),
      appleRenewalInfo() as never,
    );

    expect(subscription).toMatchObject({ userId, provider: 'apple' });
  });

  it('keeps App Store billing when an old Stripe subscription ends', async () => {
    await prisma.subscription.create({
      data: {
        userId,
        plan: 'SUPPORTER',
        provider: 'stripe',
        status: 'canceled',
        stripeSubscriptionId: 'sub_old',
        stripeCustomerId: 'cus_1',
      },
    });
    await purchase();

    await service.updateSubscriptionFromWebhook({
      id: 'sub_old',
      customer: 'cus_1',
      status: 'canceled',
      cancel_at_period_end: false,
      trial_end: null,
      items: { data: [] },
    } as unknown as Stripe.Subscription);

    expect(await service.getCurrentSubscription(userId)).toMatchObject({
      provider: 'apple',
      status: 'active',
    });
  });

  it('sends App Store subscribers to iOS settings to change their subscription', async () => {
    await purchase();

    await expect(service.cancelSubscription(userId)).rejects.toThrow(
      'MANAGED_BY_APP_STORE',
    );
    await expect(service.assertBilledByStripe(userId)).rejects.toThrow(
      'MANAGED_BY_APP_STORE',
    );
  });

  it('lets a lapsed App Store subscriber subscribe on the web', async () => {
    await purchase(userId, { expiresDate: Date.now() - DAY });

    expect(await service.getCurrentSubscription(userId)).toMatchObject({
      provider: 'apple',
      status: 'canceled',
    });
    await expect(service.assertBilledByStripe(userId)).resolves.toBeUndefined();
  });

  describe('and a Coach plan bought on the web', () => {
    const YEAR_END = Date.now() + 340 * DAY;
    const renewal = (autoRenewStatus: 0 | 1) =>
      appleRenewalInfo({ autoRenewStatus }) as never;
    const row = () => service.getCurrentSubscription(userId);
    const warnings = () =>
      emit.mock.calls.filter(([slug]) => slug === StoreStillRenewsEvent.SLUG);
    const buyCoachPro = () =>
      service.saveStripeSubscription(userId, 'cus_coach', coachProOnStripe());

    /** Supporter for a year on the App Store, renewal on or off */
    async function yearly(renews: boolean) {
      await purchase(userId, { expiresDate: YEAR_END });
      await service.applyAppleNotification(
        transaction({ expiresDate: YEAR_END }),
        renewal(renews ? 1 : 0),
      );
    }

    it('may be bought once the subscription will not renew, and nothing else', async () => {
      await yearly(true);
      await expect(
        service.assertBilledByStripe(userId, Offer.COACH_PRO),
      ).rejects.toThrow('MANAGED_BY_APP_STORE');

      await yearly(false);
      for (const offer of [Offer.COACH, Offer.COACH_PRO] as const) {
        await expect(
          service.assertBilledByStripe(userId, offer),
        ).resolves.toBeUndefined();
      }
      // Supporter again, and the billing portal
      await expect(
        service.assertBilledByStripe(userId, Offer.SUPPORTER),
      ).rejects.toThrow('MANAGED_BY_APP_STORE');
      await expect(service.assertBilledByStripe(userId)).rejects.toThrow(
        'MANAGED_BY_APP_STORE',
      );
    });

    it.each(['legacyCoaching', 'isFounder'])(
      'is refused to someone who would lose unlimited athletes (%s)',
      async (flag) => {
        await yearly(false);
        await prisma.subscription.update({
          where: { userId },
          data: { [flag]: true },
        });
        await expect(
          service.assertBilledByStripe(userId, Offer.COACH),
        ).rejects.toThrow('MANAGED_BY_APP_STORE');
      },
    );

    it('opens a payment page that keeps the running trial, whatever old Stripe id the row has', async () => {
      await yearly(false);
      const trialEnd = new Date(Date.now() + 11 * DAY);
      await prisma.subscription.update({
        where: { userId },
        data: {
          stripeSubscriptionId: 'sub_old',
          coachTrialUsedAt: new Date(Date.now() - 19 * DAY),
          coachTrialEndsAt: trialEnd,
        },
      });
      const createCheckoutSession = jest
        .fn()
        .mockResolvedValue({ id: 'cs_1', url: 'https://checkout.test' });
      const changeSubscriptionPrice = jest.fn();
      const controller = new SubscriptionController(
        service,
        {
          getOrCreateCustomer: async () => ({ id: 'cus_coach' }),
          createCheckoutSession,
          changeSubscriptionPrice,
        } as never,
        {} as never,
        {} as never,
        {} as never,
        prisma,
        { emit } as never,
        {} as never,
        {} as never,
        {} as never,
      );

      await expect(
        controller.createCheckoutSession({ userId } as never, {
          offer: Offer.COACH_PRO,
          interval: BillingInterval.YEAR,
          acceptTerms: true,
          successUrl: 'https://app.test/ok',
          cancelUrl: 'https://app.test/no',
        }),
      ).resolves.toEqual({ sessionId: 'cs_1', url: 'https://checkout.test' });
      expect(changeSubscriptionPrice).not.toHaveBeenCalled();
      expect(createCheckoutSession.mock.calls[0]).toContainEqual(trialEnd);
    });

    it('is received once paid, and survives what the App Store says later', async () => {
      await yearly(false);
      await buyCoachPro();
      const coachPro = {
        plan: 'COACH_PRO',
        provider: 'stripe',
        status: 'trialing',
        stripeSubscriptionId: 'sub_coach',
      };
      expect(await row()).toMatchObject(coachPro);
      expect(await service.getMaxAthletesForUser(userId)).toBeNull();
      expect(warnings()).toEqual([]);

      // The end of the store's period, then a refund by Apple
      await service.applyAppleNotification(
        transaction({ expiresDate: Date.now() - 1000 }),
        renewal(0),
      );
      await service.applyAppleNotification(
        transaction({ expiresDate: YEAR_END, revocationDate: Date.now() }),
        null,
      );
      expect(await row()).toMatchObject(coachPro);
      expect(warnings()).toEqual([]);
    });

    it('is received by the webhook that comes before the checkout’s', async () => {
      await yearly(false);
      await prisma.subscription.update({
        where: { userId },
        data: { stripeSubscriptionId: 'sub_coach' },
      });
      await service.updateSubscriptionFromWebhook(coachProOnStripe());
      expect(await row()).toMatchObject({
        plan: 'COACH_PRO',
        provider: 'stripe',
      });
    });

    it('leaves Supporter alone while its payment is not made', async () => {
      await yearly(false);
      await service.saveStripeSubscription(
        userId,
        'cus_coach',
        coachProOnStripe({ status: 'incomplete' }),
      );
      expect(await row()).toMatchObject({
        plan: 'SUPPORTER',
        provider: 'apple',
      });
    });

    it('keeps its place while Stripe retries a payment', async () => {
      await yearly(false);
      await buyCoachPro();
      await service.updateSubscriptionFromWebhook(
        coachProOnStripe({ status: 'past_due' }),
      );
      await service.applyAppleNotification(
        transaction({ expiresDate: YEAR_END }),
        renewal(0),
      );
      expect(await row()).toMatchObject({
        plan: 'COACH_PRO',
        provider: 'stripe',
        status: 'past_due',
      });
    });

    it('is received too when renewal was turned back on before paying, with a warning', async () => {
      await yearly(true);
      await buyCoachPro();
      expect(await row()).toMatchObject({ plan: 'COACH_PRO' });
      expect(warnings()).toEqual([
        [
          StoreStillRenewsEvent.SLUG,
          {
            payload: { userId, store: 'apple', renewsAt: new Date(YEAR_END) },
          },
        ],
      ]);
    });

    it('warns when renewal is turned back on from the phone, even while Coach is ending', async () => {
      await yearly(false);
      await buyCoachPro();
      const turnedOn = () =>
        service.applyAppleNotification(
          transaction({ expiresDate: YEAR_END }),
          renewal(1),
        );
      await turnedOn();
      expect(warnings()).toHaveLength(1);
      expect(await row()).toMatchObject({ plan: 'COACH_PRO' });

      emit.mockClear();
      await service.updateSubscriptionFromWebhook(
        coachProOnStripe({ cancel_at_period_end: true }),
      );
      await turnedOn();
      expect(warnings()).toHaveLength(1);
    });

    it('keeps its place when a Supporter subscription paid beside it renews', async () => {
      await yearly(false);
      await buyCoachPro();
      const supporter = coachProOnStripe({ id: 'sub_old', status: 'active' });
      supporter.items.data[0].price.lookup_key = 'supporter_500_month';
      await service.saveStripeSubscription(userId, 'cus_coach', supporter);
      expect(await row()).toMatchObject({
        plan: 'COACH_PRO',
        stripeSubscriptionId: 'sub_coach',
      });
    });

    it('is not erased by an App Store update that read the row just before', async () => {
      await yearly(false);
      const read = await row();
      await buyCoachPro();
      jest
        .spyOn(prisma.subscription, 'findUnique')
        .mockResolvedValueOnce(read as never);
      await service.applyAppleNotification(
        transaction({ expiresDate: YEAR_END }),
        renewal(0),
      );
      expect(await row()).toMatchObject({
        plan: 'COACH_PRO',
        provider: 'stripe',
        stripeSubscriptionId: 'sub_coach',
      });
    });

    it('does not come back over a restored purchase with a late event', async () => {
      await yearly(false);
      await buyCoachPro();
      const ended = coachProOnStripe({ status: 'canceled' });
      await service.updateSubscriptionFromWebhook(ended);
      await purchase(userId, { expiresDate: YEAR_END });

      getSubscription.mockResolvedValue(ended);
      await service.updateSubscriptionFromWebhook(coachProOnStripe());
      expect(await row()).toMatchObject({
        plan: 'SUPPORTER',
        provider: 'apple',
      });
    });

    it('gives the months already paid back, by a restore, when Coach ends first', async () => {
      await yearly(false);
      await buyCoachPro();
      await service.updateSubscriptionFromWebhook(
        coachProOnStripe({ status: 'canceled', cancel_at_period_end: true }),
      );
      expect(await service.hasAIFeaturesAccess(userId)).toBe(false);

      await purchase(userId, { expiresDate: YEAR_END });
      expect(await row()).toMatchObject({
        plan: 'SUPPORTER',
        provider: 'apple',
        status: 'active',
        currentPeriodEnd: new Date(YEAR_END),
        // Not known without renewal info: never taken as cancelled
        cancelAtPeriodEnd: false,
      });
    });
  });

  it('ends access at the end of the period even without a notification', async () => {
    await purchase();
    await prisma.subscription.update({
      where: { userId },
      data: { currentPeriodEnd: new Date(Date.now() - DAY) },
    });

    expect(await service.hasAIFeaturesAccess(userId)).toBe(false);
  });
});
