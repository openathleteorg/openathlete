import Stripe from 'stripe';

import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { ClubPlanService } from '../services/club-plan.service';
import { StripeService } from '../services/stripe.service';
import { SubscriptionService } from '../services/subscription.service';
import { StripeWebhookController } from './stripe-webhook.controller';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );
}

const WEBHOOK_SECRET = 'whsec_integration';
// 2026-12-12T10:00:00Z
const PAID_AT = 1797069600;

/**
 * The webhook as Stripe calls it: events signed with the endpoint's secret,
 * checked by the real StripeService, written by the real SubscriptionService.
 * Only Stripe's own API is faked (the customer the session belongs to).
 */
describe('Stripe webhook, one-time payments (PostgreSQL)', () => {
  let prisma: PrismaService;
  let controller: StripeWebhookController;
  let stripeService: StripeService;
  let userId: number;
  const analytics = { send: jest.fn() };
  const emit = jest.fn();

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const env: Record<string, string> = {
      STRIPE_SECRET_KEY: 'sk_test_integration',
      STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
      APP_URL: 'https://app.test',
    };
    const config = {
      get: (key: string) => env[key],
    } as unknown as ConfigService<ApiEnvSchemaType, true>;
    const stripe = new StripeService(config);
    jest.spyOn(stripe['stripe'].customers, 'retrieve').mockImplementation((() =>
      Promise.resolve({
        id: 'cus_1',
        metadata: { userId: String(userId) },
      })) as never);
    stripeService = stripe;
    const subscriptions = new SubscriptionService(prisma, stripe);
    controller = new StripeWebhookController(
      stripe,
      subscriptions,
      prisma,
      { emit } as never,
      config,
      new ClubPlanService(
        prisma,
        stripe,
        subscriptions,
        config,
        { emit } as never,
        analytics as never,
      ),
      analytics as never,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await prisma.$executeRawUnsafe(
      'TRUNCATE "user", club, subscription, supporter_payment RESTART IDENTITY CASCADE',
    );
    const user = await prisma.user.create({
      data: {
        email: 'once@example.com',
        password: 'x',
        firstName: 'Ada',
        lastName: 'B',
      },
    });
    userId = user.userId;
  });

  /** Sends an event the way Stripe does: its raw body and its signature */
  function receive(
    event: { id: string; type: string; created?: number; object: unknown },
    secret = WEBHOOK_SECRET,
  ) {
    const payload = JSON.stringify({
      id: event.id,
      object: 'event',
      type: event.type,
      created: event.created ?? PAID_AT,
      data: { object: event.object },
    });
    const signature = Stripe.webhooks.generateTestHeaderString({
      payload,
      secret,
    });
    return controller.handleWebhook(
      { rawBody: Buffer.from(payload) } as never,
      signature,
    );
  }

  const session = (overrides: Record<string, unknown> = {}) => ({
    id: 'cs_1',
    object: 'checkout.session',
    mode: 'payment',
    payment_status: 'paid',
    customer: 'cus_1',
    subscription: null,
    payment_intent: 'pi_1',
    amount_total: 5000,
    currency: 'eur',
    consent: null,
    metadata: {
      kind: 'supporter_once',
      months: '12',
      source: 'supporter_offer',
      terms_of_sale_version: '2026-12-12',
      terms_accepted_at: '2026-12-12T09:59:00.000Z',
    },
    ...overrides,
  });
  const completed = (
    overrides: Record<string, unknown> = {},
    id = 'evt_1',
  ) => ({
    id,
    type: 'checkout.session.completed',
    object: session(overrides),
  });
  const refunded = (overrides: Record<string, unknown> = {}) => ({
    id: 'evt_refund',
    type: 'charge.refunded',
    // Eight days later
    created: PAID_AT + 8 * 86_400,
    object: {
      id: 'ch_1',
      object: 'charge',
      customer: 'cus_1',
      payment_intent: 'pi_1',
      amount: 5000,
      amount_refunded: 5000,
      refunded: true,
      currency: 'eur',
      ...overrides,
    },
  });
  const row = () => prisma.subscription.findUnique({ where: { userId } });
  const started = () =>
    analytics.send.mock.calls.filter(
      ([, event]) => event === 'subscription_started',
    );

  it('gives twelve months for a paid session, and says so once', async () => {
    await receive(completed());

    expect(await row()).toMatchObject({
      plan: 'SUPPORTER',
      provider: 'stripe',
      billingInterval: 'once',
      status: 'active',
      amountCents: 5000,
      stripeCustomerId: 'cus_1',
      currentPeriodStart: new Date(PAID_AT * 1000),
      currentPeriodEnd: new Date('2027-12-12T10:00:00Z'),
    });
    expect(await prisma.supporterPayment.findMany()).toEqual([
      expect.objectContaining({
        userId,
        stripeCheckoutSessionId: 'cs_1',
        stripePaymentIntentId: 'pi_1',
        amountCents: 5000,
        months: 12,
        termsOfSaleVersion: '2026-12-12',
        termsAcceptedAt: new Date('2026-12-12T09:59:00.000Z'),
      }),
    ]);
    expect(started()).toEqual([
      [
        userId,
        'subscription_started',
        expect.objectContaining({
          interval: 'once',
          amount_cents: 5000,
          source: 'supporter_offer',
        }),
        expect.objectContaining({
          set: { plan: 'SUPPORTER', store: 'stripe' },
        }),
      ],
    ]);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('counts the same session once, told twice or by two events', async () => {
    await receive(completed());
    // Stripe retries the event, then tells of the settled payment as well
    await receive(completed());
    await receive({
      id: 'evt_2',
      type: 'checkout.session.async_payment_succeeded',
      object: session(),
    });

    expect((await row())?.currentPeriodEnd).toEqual(
      new Date('2027-12-12T10:00:00Z'),
    );
    expect(await prisma.supporterPayment.count()).toBe(1);
    expect(started()).toHaveLength(1);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('waits for a bank debit to settle before giving anything', async () => {
    await receive(completed({ payment_status: 'unpaid' }));
    expect(await row()).toBeNull();
    expect(await prisma.supporterPayment.count()).toBe(0);

    await receive({
      id: 'evt_2',
      type: 'checkout.session.async_payment_succeeded',
      // Three days later
      created: PAID_AT + 3 * 86_400,
      object: session(),
    });
    expect(await row()).toMatchObject({
      billingInterval: 'once',
      status: 'active',
      currentPeriodEnd: new Date('2027-12-15T10:00:00Z'),
    });
  });

  it('gives nothing when the bank debit fails', async () => {
    await receive(completed({ payment_status: 'unpaid' }));
    await receive({
      id: 'evt_2',
      type: 'checkout.session.async_payment_failed',
      object: session({ payment_status: 'unpaid' }),
    });

    expect(await row()).toBeNull();
    expect(started()).toHaveLength(0);
  });

  it('adds the months of a second payment after the first', async () => {
    await receive(completed());
    await receive(
      completed({ id: 'cs_2', payment_intent: 'pi_2' }, 'evt_second'),
    );

    expect((await row())?.currentPeriodEnd).toEqual(
      new Date('2028-12-12T10:00:00Z'),
    );
    expect(await prisma.supporterPayment.count()).toBe(2);
  });

  it('takes the months back on a full refund, once', async () => {
    await receive(completed());
    await receive(refunded());
    await receive(refunded());

    expect(await row()).toMatchObject({
      status: 'canceled',
      currentPeriodEnd: new Date((PAID_AT + 8 * 86_400) * 1000),
    });
    expect(
      await prisma.supporterPayment.findUniqueOrThrow({
        where: { stripePaymentIntentId: 'pi_1' },
      }),
    ).toMatchObject({ refundedAt: new Date((PAID_AT + 8 * 86_400) * 1000) });
    expect(
      analytics.send.mock.calls.filter(
        ([, event, properties]) =>
          event === 'subscription_canceled' && properties.reason === 'refunded',
      ),
    ).toHaveLength(1);
  });

  it('keeps the months on a partial refund', async () => {
    await receive(completed());
    await receive(refunded({ amount_refunded: 1500, refunded: false }));

    expect(await row()).toMatchObject({
      status: 'active',
      currentPeriodEnd: new Date('2027-12-12T10:00:00Z'),
    });
  });

  it('is not undone by an older subscription ending, heard of late', async () => {
    await receive(completed({}, 'evt_1'));
    // The months must be running when the late event is handled
    await prisma.subscription.update({
      where: { userId },
      data: { currentPeriodEnd: new Date(Date.now() + 300 * 86_400_000) },
    });
    jest.clearAllMocks();

    await receive({
      id: 'evt_late',
      type: 'customer.subscription.deleted',
      object: {
        id: 'sub_old',
        object: 'subscription',
        customer: 'cus_1',
        status: 'canceled',
        cancel_at_period_end: false,
        items: { data: [] },
      },
    });

    expect(await row()).toMatchObject({
      billingInterval: 'once',
      status: 'active',
      stripeSubscriptionId: null,
    });
    expect(analytics.send).not.toHaveBeenCalled();
  });

  describe("a club's Club plan", () => {
    const clubSubscription = (clubId: number, status = 'active') => ({
      id: 'sub_club',
      object: 'subscription',
      customer: 'cus_club',
      status,
      cancel_at_period_end: false,
      metadata: { kind: 'club_plan', club_id: String(clubId) },
      items: {
        data: [
          {
            current_period_end: PAID_AT + 365 * 86_400,
            price: { lookup_key: 'club_15000_year', unit_amount: 15000 },
          },
        ],
      },
    });

    it('is saved for the club, never as a subscription of who paid', async () => {
      const club = await prisma.club.create({
        data: {
          name: 'Lakeside Runners',
          members: { create: { userId, role: 'OWNER' } },
        },
      });
      jest
        .spyOn(stripeService, 'getSubscription')
        .mockResolvedValue(clubSubscription(club.clubId) as never);

      await receive(
        completed({
          mode: 'subscription',
          customer: 'cus_club',
          subscription: 'sub_club',
          payment_intent: null,
          amount_total: 15000,
          metadata: {
            kind: 'club_plan',
            club_id: String(club.clubId),
            user_id: String(userId),
          },
        }),
      );

      expect(
        await prisma.clubSubscription.findUnique({
          where: { clubId: club.clubId },
        }),
      ).toMatchObject({
        status: 'active',
        stripeCustomerId: 'cus_club',
        stripeSubscriptionId: 'sub_club',
      });
      // The owner is still on the free plan: the club pays, not them
      expect(await row()).toBeNull();
      expect(started()).toHaveLength(0);
      expect(analytics.send.mock.calls.map(([, event]) => event)).toEqual([
        'club_plan_started',
      ]);
      expect(emit).toHaveBeenCalledTimes(1);

      // Its renewals and its end follow the same road
      await receive({
        id: 'evt_end',
        type: 'customer.subscription.deleted',
        object: clubSubscription(club.clubId, 'canceled'),
      });
      expect(
        await prisma.clubSubscription.findUnique({
          where: { clubId: club.clubId },
        }),
      ).toMatchObject({ status: 'canceled' });
      expect(await row()).toBeNull();
    });

    it('saves an Organisation with its tier, and confirms it before VAT', async () => {
      const club = await prisma.club.create({
        data: {
          name: 'Lakeside Coaching',
          members: { create: { userId, role: 'OWNER' } },
        },
      });
      const organisation = {
        ...clubSubscription(club.clubId),
        start_date: PAID_AT,
        metadata: { kind: 'organisation', club_id: String(club.clubId) },
        items: {
          data: [
            {
              current_period_end: PAID_AT + 30 * 86_400,
              price: {
                lookup_key: 'organisation_600_monthly',
                unit_amount: 52500,
                recurring: { interval: 'month' },
              },
            },
          ],
        },
      };
      jest
        .spyOn(stripeService, 'getSubscription')
        .mockResolvedValue(organisation as never);

      await receive(
        completed({
          mode: 'subscription',
          customer: 'cus_club',
          subscription: 'sub_club',
          payment_intent: null,
          amount_total: 60500,
          currency: 'usd',
          metadata: {
            kind: 'organisation',
            club_id: String(club.clubId),
            user_id: String(userId),
          },
        }),
      );

      expect(
        await prisma.clubSubscription.findUnique({
          where: { clubId: club.clubId },
        }),
      ).toMatchObject({
        offer: 'ORGANISATION',
        athleteLimit: 600,
        status: 'active',
      });
      expect(await row()).toBeNull();
      expect(analytics.send.mock.calls[0][1]).toBe('club_plan_started');
      expect(analytics.send.mock.calls[0][2]).toMatchObject({
        offer: 'ORGANISATION',
        tier: 600,
        currency: 'usd',
      });
      expect(emit.mock.calls[0][1]).toMatchObject({
        payload: {
          params: expect.objectContaining({
            offer: 'ORGANISATION',
            athlete_limit: 600,
            currency: 'usd',
            interval: 'month',
          }),
        },
      });
    });

    it('keeps the commitment of an Organisation whatever price Stripe moves it to', async () => {
      const club = await prisma.club.create({
        data: {
          name: 'Lakeside Coaching',
          members: { create: { userId, role: 'OWNER' } },
        },
      });
      const start = Math.floor(Date.now() / 1000) - 30 * 86_400;
      const priced = (lookupKey: string) => ({
        ...clubSubscription(club.clubId),
        start_date: start,
        currency: 'usd',
        metadata: { kind: 'organisation', club_id: String(club.clubId) },
        items: {
          data: [
            {
              current_period_end: start + 60 * 86_400,
              price: {
                lookup_key: lookupKey,
                unit_amount: 15000,
                recurring: { interval: 'month' },
              },
            },
          ],
        },
      });
      const saved = () =>
        prisma.clubSubscription.findUnique({ where: { clubId: club.clubId } });

      await receive({
        id: 'evt_monthly',
        type: 'customer.subscription.updated',
        object: priced('organisation_150_monthly'),
      });
      const { commitmentEndsAt } = (await saved())!;
      expect(await saved()).toMatchObject({
        billing: 'monthly',
        currency: 'usd',
      });
      expect(commitmentEndsAt!.getTime()).toBeGreaterThan(Date.now());

      // Moved to flexible billing from Stripe's Dashboard, mid-commitment
      await receive({
        id: 'evt_flexible',
        type: 'customer.subscription.updated',
        object: priced('organisation_150_flexible'),
      });
      expect(await saved()).toMatchObject({
        billing: 'flexible',
        commitmentEndsAt,
      });
    });

    it('does not fail the webhook when the club was deleted meanwhile', async () => {
      await expect(
        receive({
          id: 'evt_gone',
          type: 'customer.subscription.updated',
          object: clubSubscription(4242),
        }),
      ).resolves.toBeUndefined();
      expect(await prisma.clubSubscription.count()).toBe(0);
    });
  });

  describe('a renewal Stripe could not charge', () => {
    const failed = (overrides: Record<string, unknown> = {}) => ({
      id: 'evt_failed',
      type: 'invoice.payment_failed',
      object: {
        id: 'in_1',
        object: 'invoice',
        customer: 'cus_1',
        billing_reason: 'subscription_cycle',
        attempt_count: 1,
        amount_due: 500,
        currency: 'eur',
        ...overrides,
      },
    });
    const told = () =>
      emit.mock.calls.filter(([slug]) => slug === 'billing.payment-failed');

    beforeEach(async () => {
      await prisma.subscription.create({
        data: {
          userId,
          plan: 'SUPPORTER',
          status: 'active',
          provider: 'stripe',
          stripeCustomerId: 'cus_1',
          stripeSubscriptionId: 'sub_1',
          billingInterval: 'month',
          amountCents: 500,
          currency: 'eur',
        },
      });
    });

    it('is told to the subscriber, with the invoice it is about', async () => {
      await receive(failed());

      expect(told()).toEqual([
        ['billing.payment-failed', { payload: { userId, invoiceId: 'in_1' } }],
      ]);
      expect(analytics.send).toHaveBeenCalledWith(
        userId,
        'subscription_payment_failed',
        expect.objectContaining({ attempt: 1, amount: 5 }),
        expect.anything(),
      );
    });

    it('is not for the invoice of another customer', async () => {
      await receive(failed({ customer: 'cus_club' }));

      expect(told()).toEqual([]);
    });
  });

  it('hands over the link of an unpaid payment page, and saves nothing', async () => {
    await receive({
      id: 'evt_expired',
      type: 'checkout.session.expired',
      object: session({
        payment_status: 'unpaid',
        status: 'expired',
        metadata: { kind: 'supporter_once', user_id: String(userId) },
        after_expiration: { recovery: { url: 'https://buy.stripe.com/r/abc' } },
      }),
    });

    expect(emit).toHaveBeenCalledWith('billing.checkout-recoverable', {
      payload: { userId, recoveryUrl: 'https://buy.stripe.com/r/abc' },
    });
    expect(await row()).toBeNull();
  });

  it('ignores an event that Stripe did not sign', async () => {
    await receive(completed(), 'whsec_someone_else');

    expect(await row()).toBeNull();
    expect(await prisma.supporterPayment.count()).toBe(0);
  });

  it('leaves another payment of the customer alone', async () => {
    await receive(completed({ metadata: {} }));

    expect(await row()).toBeNull();
  });
});
