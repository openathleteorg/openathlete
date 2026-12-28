import { Offer } from '@openathlete/shared';

import { StoreStillRenewsEvent } from 'src/events';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  TestGooglePlayService,
  googlePlayConfig,
  googlePurchase,
  pushAuthorization,
  pushBody,
} from '../google/google-play.fixture';
import { coachProOnStripe } from '../services/stripe-subscription.fixture';
import { SubscriptionService } from '../services/subscription.service';
import {
  GoogleNotificationsController,
  GooglePlayController,
} from './google-play.controller';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );
}

const FAR = '2099-12-12T10:00:00Z';
const PAST = '2020-01-01T00:00:00Z';

/**
 * Google Play Billing end to end on the server: the endpoints the Android
 * app and Pub/Sub call, the real subscription service and database, and a
 * Google that lives in memory.
 */
describe('Google Play purchases and notifications (PostgreSQL)', () => {
  let prisma: PrismaService;
  let google: TestGooglePlayService;
  let subscriptions: SubscriptionService;
  let purchases: GooglePlayController;
  let notifications: GoogleNotificationsController;
  let userId: number;
  let otherUserId: number;
  const analytics = { send: jest.fn() };
  const emit = jest.fn();

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await prisma.$executeRawUnsafe(
      'TRUNCATE "user", subscription RESTART IDENTITY CASCADE',
    );
    const create = (email: string) =>
      prisma.user.create({
        data: { email, password: 'x', firstName: 'Ada', lastName: 'B' },
      });
    userId = (await create('android@example.com')).userId;
    otherUserId = (await create('other@example.com')).userId;

    const config = googlePlayConfig();
    google = new TestGooglePlayService(config);
    subscriptions = new SubscriptionService(
      prisma,
      { billingEnabled: true, intervalOfPrice: () => null } as never,
      { emit } as never,
    );
    purchases = new GooglePlayController(
      google,
      subscriptions,
      prisma,
      { emit } as never,
      config,
      analytics as never,
    );
    notifications = new GoogleNotificationsController(
      google,
      subscriptions,
      analytics as never,
    );
  });

  const user = (id = userId) => ({ userId: id }) as never;
  const record = (purchaseToken: string, id = userId) =>
    purchases.recordPurchase(user(id), { purchaseToken });
  const row = (id = userId) =>
    prisma.subscription.findUnique({ where: { userId: id } });
  const notify = (
    type: number,
    purchaseToken: string,
    messageId = `msg-${type}`,
  ) =>
    notifications.handleNotification(
      pushAuthorization(),
      pushBody(
        {
          subscriptionNotification: {
            notificationType: type,
            purchaseToken,
            subscriptionId: 'supporter',
          },
        },
        messageId,
      ),
    );
  const events = (name: string) =>
    analytics.send.mock.calls.filter(([, event]) => event === name);

  it('records a purchase read back from Google, and acknowledges it', async () => {
    google.purchases.set('tok-1', googlePurchase({ expiryTime: FAR }));

    await expect(record('tok-1')).resolves.toEqual({ entitled: true });

    expect(await row()).toMatchObject({
      plan: 'SUPPORTER',
      provider: 'google',
      billingInterval: 'year',
      amountCents: 5000,
      status: 'active',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: new Date(FAR),
      googlePurchaseToken: 'tok-1',
      googleOrderId: 'GPA.1234-5678-9012-34567',
    });
    expect(subscriptions.entitlements((await row())!).supporterPerks).toBe(
      true,
    );
    // Left unacknowledged, Google refunds after three days
    expect(google.acknowledged).toEqual(['tok-1']);
    expect(events('subscription_started')).toEqual([
      [
        userId,
        'subscription_started',
        expect.objectContaining({
          provider: 'google',
          interval: 'year',
          amount_cents: 5000,
        }),
        expect.objectContaining({
          set: { plan: 'SUPPORTER', store: 'google' },
        }),
      ],
    ]);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('counts a token once: a restore changes nothing and starts nothing', async () => {
    google.purchases.set('tok-1', googlePurchase({ expiryTime: FAR }));

    await record('tok-1');
    await record('tok-1');

    expect(await prisma.subscription.count()).toBe(1);
    expect(google.acknowledged).toEqual(['tok-1']);
    expect(events('subscription_started')).toHaveLength(1);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('refuses a token Google does not know, and a product that is not ours', async () => {
    await expect(record('made-up')).rejects.toThrow('INVALID_GOOGLE_PURCHASE');

    google.purchases.set(
      'tok-2',
      googlePurchase({ basePlanId: 'lifetime', expiryTime: FAR }),
    );
    await expect(record('tok-2')).rejects.toThrow('UNKNOWN_GOOGLE_PRODUCT');
    expect(await row()).toMatchObject({ plan: 'FREE' });
    expect(google.acknowledged).toEqual([]);
  });

  it('says to try again when Google cannot be reached', async () => {
    google.purchases.set('tok-1', googlePurchase({ expiryTime: FAR }));
    google.failWith = 503;

    await expect(record('tok-1')).rejects.toThrow('GOOGLE_PLAY_UNAVAILABLE');
    expect(await row()).toBeNull();
  });

  it('never gives one purchase to two accounts', async () => {
    google.purchases.set('tok-1', googlePurchase({ expiryTime: FAR }));
    await record('tok-1');

    await expect(record('tok-1', otherUserId)).rejects.toThrow(
      'GOOGLE_PURCHASE_OF_ANOTHER_ACCOUNT',
    );
    expect(await row(otherUserId)).toMatchObject({ plan: 'FREE' });
  });

  it('refuses a purchase made for another account of the app', async () => {
    const mine = await subscriptions.getOrCreateAppleAccountToken(userId);
    const theirs =
      await subscriptions.getOrCreateAppleAccountToken(otherUserId);
    google.purchases.set(
      'tok-1',
      googlePurchase({
        expiryTime: FAR,
        externalAccountIdentifiers: { obfuscatedExternalAccountId: theirs },
      }),
    );

    await expect(record('tok-1')).rejects.toThrow(
      'GOOGLE_PURCHASE_OF_ANOTHER_ACCOUNT',
    );
    expect(mine).not.toBe(theirs);
    await expect(record('tok-1', otherUserId)).resolves.toEqual({
      entitled: true,
    });
  });

  it('leaves a subscription another store bills alone', async () => {
    await prisma.subscription.create({
      data: {
        userId,
        plan: 'SUPPORTER',
        provider: 'stripe',
        status: 'active',
        billingInterval: 'month',
        stripeSubscriptionId: 'sub_1',
        isFounder: true,
      },
    });
    google.purchases.set('tok-1', googlePurchase({ expiryTime: FAR }));

    await expect(record('tok-1')).rejects.toThrow('ALREADY_SUPPORTER');
    expect(await row()).toMatchObject({
      provider: 'stripe',
      stripeSubscriptionId: 'sub_1',
      isFounder: true,
    });
  });

  it('gives no rights for a purchase not paid yet, then gives them when it is', async () => {
    google.purchases.set(
      'tok-1',
      googlePurchase({
        subscriptionState: 'SUBSCRIPTION_STATE_PENDING',
        expiryTime: FAR,
      }),
    );

    await expect(record('tok-1')).resolves.toEqual({ entitled: false });
    expect(google.acknowledged).toEqual([]);
    expect(events('subscription_started')).toHaveLength(0);

    // Paid: Google says so (SUBSCRIPTION_PURCHASED)
    google.purchases.get('tok-1')!.subscriptionState =
      'SUBSCRIPTION_STATE_ACTIVE';
    await notify(4, 'tok-1');

    expect(await row()).toMatchObject({ status: 'active' });
    expect(google.acknowledged).toEqual(['tok-1']);
  });

  describe('a notification', () => {
    beforeEach(async () => {
      google.purchases.set('tok-1', googlePurchase({ expiryTime: FAR }));
      await record('tok-1');
      jest.clearAllMocks();
    });

    it('of a renewal moves the end of the period, read from Google', async () => {
      const purchase = google.purchases.get('tok-1')!;
      purchase.lineItems![0].expiryTime = '2100-12-12T10:00:00Z';
      purchase.lineItems![0].latestSuccessfulOrderId =
        'GPA.1234-5678-9012-34567..0';

      await expect(notify(2, 'tok-1')).resolves.toEqual({ received: true });

      expect(await row()).toMatchObject({
        status: 'active',
        currentPeriodEnd: new Date('2100-12-12T10:00:00Z'),
        googleOrderId: 'GPA.1234-5678-9012-34567..0',
      });
      expect(events('subscription_renewed')).toHaveLength(1);
    });

    it('of a cancellation keeps the rights until the period ends', async () => {
      const purchase = google.purchases.get('tok-1')!;
      purchase.subscriptionState = 'SUBSCRIPTION_STATE_CANCELED';
      purchase.lineItems![0].autoRenewingPlan = { autoRenewEnabled: false };

      await notify(3, 'tok-1');

      const subscription = (await row())!;
      expect(subscription).toMatchObject({
        status: 'active',
        cancelAtPeriodEnd: true,
      });
      expect(subscriptions.isEntitled(subscription)).toBe(true);
      expect(events('subscription_canceled')).toHaveLength(0);
    });

    it('of an expiry, a hold or a revocation ends the rights', async () => {
      const purchase = google.purchases.get('tok-1')!;

      purchase.subscriptionState = 'SUBSCRIPTION_STATE_ON_HOLD';
      await notify(5, 'tok-1');
      expect(await row()).toMatchObject({ status: 'past_due' });
      expect(subscriptions.isEntitled((await row())!)).toBe(false);
      expect(events('subscription_payment_failed')).toHaveLength(1);

      purchase.subscriptionState = 'SUBSCRIPTION_STATE_EXPIRED';
      purchase.lineItems![0].expiryTime = PAST;
      await notify(13, 'tok-1');
      expect(await row()).toMatchObject({ status: 'canceled' });
      expect(events('subscription_canceled')).toEqual([
        [
          userId,
          'subscription_canceled',
          expect.objectContaining({ provider: 'google' }),
          expect.objectContaining({ set: { plan: 'FREE' } }),
        ],
      ]);
    });

    it('of a refund ends the rights and says so', async () => {
      const purchase = google.purchases.get('tok-1')!;
      purchase.subscriptionState = 'SUBSCRIPTION_STATE_EXPIRED';
      purchase.lineItems![0].expiryTime = PAST;

      await notifications.handleNotification(
        pushAuthorization(),
        pushBody({
          voidedPurchaseNotification: {
            purchaseToken: 'tok-1',
            orderId: 'GPA.1234-5678-9012-34567',
          },
        }),
      );

      expect(await row()).toMatchObject({ status: 'canceled' });
      expect(events('subscription_refunded')).toHaveLength(1);
    });

    it('told twice changes nothing more, and is reported once', async () => {
      const purchase = google.purchases.get('tok-1')!;
      purchase.lineItems![0].expiryTime = '2100-12-12T10:00:00Z';

      await notify(2, 'tok-1', 'msg-renew');
      await notify(2, 'tok-1', 'msg-renew');

      expect(await prisma.subscription.count()).toBe(1);
      const uuids = events('subscription_renewed').map(
        ([, , , options]) => (options as { uuid: string }).uuid,
      );
      // The same event id both times: PostHog keeps one
      expect(uuids).toHaveLength(2);
      expect(new Set(uuids).size).toBe(1);
    });

    it('follows a change of plan made in Google Play: the new token replaces the old', async () => {
      google.purchases.set(
        'tok-2',
        googlePurchase({
          basePlanId: 'month-800',
          expiryTime: FAR,
          linkedPurchaseToken: 'tok-1',
        }),
      );

      await notify(4, 'tok-2');

      expect(await row()).toMatchObject({
        googlePurchaseToken: 'tok-2',
        billingInterval: 'month',
        amountCents: 800,
        status: 'active',
      });
      expect(await prisma.subscription.count()).toBe(1);
      expect(google.acknowledged).toEqual(['tok-1', 'tok-2']);
    });

    it('is refused when Google did not sign the push, and changes nothing', async () => {
      const purchase = google.purchases.get('tok-1')!;
      purchase.subscriptionState = 'SUBSCRIPTION_STATE_EXPIRED';
      purchase.lineItems![0].expiryTime = PAST;

      await expect(
        notifications.handleNotification(
          pushAuthorization({ aud: 'https://someone.else' }),
          pushBody({
            subscriptionNotification: {
              notificationType: 13,
              purchaseToken: 'tok-1',
            },
          }),
        ),
      ).rejects.toThrow('INVALID_PUSH_TOKEN');
      await expect(
        notifications.handleNotification(
          undefined,
          pushBody({
            subscriptionNotification: {
              notificationType: 13,
              purchaseToken: 'tok-1',
            },
          }),
        ),
      ).rejects.toThrow('MISSING_PUSH_TOKEN');

      expect(await row()).toMatchObject({ status: 'active' });
    });

    it('about a purchase nobody linked, another app or a test is acknowledged and skipped', async () => {
      google.purchases.set('tok-9', googlePurchase({ expiryTime: FAR }));

      await expect(notify(4, 'tok-9')).resolves.toEqual({ received: true });
      await expect(
        notifications.handleNotification(
          pushAuthorization(),
          pushBody({ packageName: 'com.someone.else' }),
        ),
      ).resolves.toEqual({ received: true });
      await expect(
        notifications.handleNotification(
          pushAuthorization(),
          pushBody({ testNotification: { version: '1.0' } }),
        ),
      ).resolves.toEqual({ received: true });

      expect(await prisma.subscription.count()).toBe(1);
      expect(analytics.send).not.toHaveBeenCalled();
    });

    it('asks Pub/Sub to retry when Google cannot be read', async () => {
      google.failWith = 500;

      await expect(notify(2, 'tok-1')).rejects.toThrow(
        'GOOGLE_PLAY_UNAVAILABLE',
      );
    });
  });

  it('finds the account of a purchase by its account token, before the app links it', async () => {
    const mine = await subscriptions.getOrCreateAppleAccountToken(userId);
    google.purchases.set(
      'tok-1',
      googlePurchase({
        expiryTime: FAR,
        externalAccountIdentifiers: { obfuscatedExternalAccountId: mine },
      }),
    );

    // The app closed before reporting the purchase: Google tells first
    await notify(4, 'tok-1');

    expect(await row()).toMatchObject({
      provider: 'google',
      status: 'active',
      googlePurchaseToken: 'tok-1',
    });
    expect(google.acknowledged).toEqual(['tok-1']);
  });

  it('stops giving rights at the end of the period, should the notification be missed', async () => {
    google.purchases.set(
      'tok-1',
      googlePurchase({ expiryTime: '2027-01-01T00:00:00Z' }),
    );
    await subscriptions.linkGooglePurchase(
      userId,
      'tok-1',
      google.purchases.get('tok-1')!,
      new Date('2026-12-15T00:00:00Z'),
    );
    const subscription = (await row())!;

    expect(subscription.status).toBe('active');
    expect(
      subscriptions.isEntitled(subscription, new Date('2026-12-31T00:00:00Z')),
    ).toBe(true);
    expect(
      subscriptions.isEntitled(subscription, new Date('2027-01-01T00:00:01Z')),
    ).toBe(false);
  });

  it('refuses the web checkout and portal while Google Play bills the user', async () => {
    google.purchases.set('tok-1', googlePurchase({ expiryTime: FAR }));
    await record('tok-1');

    await expect(subscriptions.assertBilledByStripe(userId)).rejects.toThrow(
      'MANAGED_BY_PLAY_STORE',
    );
    await expect(
      subscriptions.assertBilledByStripe(otherUserId),
    ).resolves.toBeUndefined();
  });

  describe('and a Coach plan bought on the web', () => {
    const cancelled = () =>
      googlePurchase({
        expiryTime: FAR,
        autoRenew: false,
        subscriptionState: 'SUBSCRIPTION_STATE_CANCELED',
        acknowledgementState: 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
      });
    const buyCoachPro = () =>
      subscriptions.saveStripeSubscription(
        userId,
        'cus_coach',
        coachProOnStripe(),
      );
    const warnings = () =>
      emit.mock.calls.filter(([slug]) => slug === StoreStillRenewsEvent.SLUG);

    it('may be bought once the subscription will not renew, and nothing else', async () => {
      google.purchases.set('tok-1', googlePurchase({ expiryTime: FAR }));
      await record('tok-1');
      await expect(
        subscriptions.assertBilledByStripe(userId, Offer.COACH_PRO),
      ).rejects.toThrow('MANAGED_BY_PLAY_STORE');

      google.purchases.set('tok-1', cancelled());
      await notify(3, 'tok-1');
      await expect(
        subscriptions.assertBilledByStripe(userId, Offer.COACH_PRO),
      ).resolves.toBeUndefined();
      await expect(
        subscriptions.assertBilledByStripe(userId, Offer.SUPPORTER),
      ).rejects.toThrow('MANAGED_BY_PLAY_STORE');
    });

    it('is received once paid, and survives an expiry and a refund heard later', async () => {
      google.purchases.set('tok-1', cancelled());
      await record('tok-1');
      await buyCoachPro();
      analytics.send.mockClear();

      google.purchases.set(
        'tok-1',
        googlePurchase({
          expiryTime: PAST,
          autoRenew: false,
          subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED',
        }),
      );
      await notify(13, 'tok-1');
      await notify(12, 'tok-1');

      expect(await row()).toMatchObject({
        plan: 'COACH_PRO',
        provider: 'stripe',
        status: 'trialing',
        stripeSubscriptionId: 'sub_coach',
      });
      // Nobody is reported as gone back to the free plan
      expect(analytics.send).not.toHaveBeenCalled();
      expect(warnings()).toEqual([]);
    });

    it('is received when Google still renews, with a warning, again if turned back on', async () => {
      google.purchases.set('tok-1', googlePurchase({ expiryTime: FAR }));
      await record('tok-1');
      await buyCoachPro();
      expect(await row()).toMatchObject({ plan: 'COACH_PRO' });
      expect(warnings()).toHaveLength(1);

      await notify(7, 'tok-1');
      expect(warnings()).toHaveLength(2);
      expect(warnings()[1][1]).toEqual({
        payload: { userId, store: 'google', renewsAt: new Date(FAR) },
      });
      expect(await row()).toMatchObject({ plan: 'COACH_PRO' });
    });

    it('leaves a purchase that gave nothing to be refunded by Google', async () => {
      await buyCoachPro();
      const mine = await subscriptions.getOrCreateAppleAccountToken(userId);
      google.purchases.set(
        'tok-1',
        googlePurchase({
          expiryTime: FAR,
          externalAccountIdentifiers: { obfuscatedExternalAccountId: mine },
        }),
      );
      await expect(record('tok-1')).rejects.toThrow('ALREADY_SUPPORTER');
      await notify(4, 'tok-1');
      expect(google.acknowledged).toEqual([]);
    });

    it('gives the months already paid back, by a restore, when Coach ends first', async () => {
      google.purchases.set('tok-1', cancelled());
      await record('tok-1');
      await buyCoachPro();
      await subscriptions.updateSubscriptionFromWebhook(
        coachProOnStripe({ status: 'canceled' }),
      );

      await expect(record('tok-1')).resolves.toEqual({ entitled: true });
      expect(await row()).toMatchObject({
        plan: 'SUPPORTER',
        provider: 'google',
        cancelAtPeriodEnd: true,
        currentPeriodEnd: new Date(FAR),
      });
    });
  });

  it('is off without its configuration', async () => {
    const off = new GooglePlayController(
      new TestGooglePlayService(
        googlePlayConfig({ GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: undefined }),
      ),
      subscriptions,
      prisma,
      { emit } as never,
      googlePlayConfig(),
    );

    await expect(
      off.recordPurchase(user(), { purchaseToken: 'tok-1' }),
    ).rejects.toThrow('PLAY_STORE_PURCHASES_DISABLED');
    await expect(off.getAccountToken(user())).rejects.toThrow(
      'PLAY_STORE_PURCHASES_DISABLED',
    );
  });
});
