import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { StripeWebhookController } from './stripe-webhook.controller';

const saved = {
  userId: 7,
  plan: 'SUPPORTER',
  amountCents: 5000,
  currency: 'eur',
  billingInterval: 'year',
  provider: 'stripe',
  isFounder: false,
};

/** The controller, receiving `event` as if Stripe had signed it */
function setup(
  event: {
    id: string;
    type: string;
    created?: number;
    data: { object: unknown };
  },
  /** The subscription of the event's Stripe customer, when they have one */
  subscription: typeof saved | null = null,
) {
  const analytics = { send: jest.fn() };
  const recordTermsAcceptance = jest.fn();
  const subscriptionService = {
    createSubscriptionFromCheckout: jest.fn().mockResolvedValue(saved),
    addOncePayment: jest.fn().mockResolvedValue({
      subscription: {
        ...saved,
        billingInterval: 'once',
        currentPeriodEnd: new Date('2027-12-01T10:00:00Z'),
      },
      added: true,
    }),
    refundOncePayment: jest.fn().mockResolvedValue(null),
    isRunningOncePayment: jest.fn().mockReturnValue(false),
    updateSubscriptionFromWebhook: jest.fn().mockResolvedValue(saved),
  };
  const emit = jest.fn();
  const controller = new StripeWebhookController(
    {
      verifyWebhookSignature: () => event,
      recordTermsAcceptance,
      stripe: {
        customers: {
          retrieve: jest.fn().mockResolvedValue({ metadata: { userId: '7' } }),
        },
      },
    } as never,
    subscriptionService as never,
    {
      subscription: { findUnique: jest.fn().mockResolvedValue(subscription) },
      user: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ email: 'runner@example.org', firstName: 'Ada' }),
      },
    } as never,
    { emit } as never,
    { get: () => 'https://app.test' } as never,
    // None of these events is a club's
    { isClubPlan: jest.fn().mockResolvedValue(false) } as never,
    analytics as never,
  );
  return {
    analytics,
    emit,
    recordTermsAcceptance,
    subscriptionService,
    receive: () =>
      controller.handleWebhook({ rawBody: Buffer.from('{}') } as never, 'sig'),
  };
}

const checkoutCompleted = (
  metadata: Record<string, string> | null,
  consent: { terms_of_service: string | null } | null = null,
) => ({
  id: 'evt_1',
  type: 'checkout.session.completed',
  // 2026-12-01T10:00:00Z
  created: 1796119200,
  data: {
    object: {
      id: 'cs_1',
      mode: 'subscription',
      customer: 'cus_1',
      subscription: 'sub_1',
      metadata,
      consent,
    },
  },
});

describe('StripeWebhookController', () => {
  it('has every event it handles in the script that sets the endpoint up', () => {
    const read = (path: string) => readFileSync(join(__dirname, path), 'utf8');
    const handled = [
      ...read('./stripe-webhook.controller.ts').matchAll(/case '([a-z_.]+)':/g),
    ].map((match) => match[1]);
    const script = read('../../../../../../scripts/stripe/setup-webhook.ts');

    expect(handled.length).toBeGreaterThan(5);
    for (const event of handled) expect(script).toContain(`"${event}"`);
  });

  it('reports a payment page left unpaid for whoever opened it, once Stripe expires it', async () => {
    const { analytics, receive } = setup({
      id: 'evt_expired',
      type: 'checkout.session.expired',
      data: {
        object: {
          id: 'cs_1',
          mode: 'subscription',
          customer: 'cus_1',
          metadata: {
            offer: 'COACH',
            interval: 'year',
            amount_cents: '12000',
            user_id: '7',
            source: 'athlete_limit',
          },
        },
      },
    });
    await receive();
    expect(analytics.send).toHaveBeenCalledWith(
      7,
      'checkout_abandoned',
      {
        offer: 'COACH',
        interval: 'year',
        amount_cents: 12000,
        source: 'athlete_limit',
        feature: null,
      },
      expect.objectContaining({ uuid: expect.any(String) }),
    );
  });

  describe('the link that reopens an unpaid payment page', () => {
    const expired = (overrides: Record<string, unknown> = {}) => ({
      id: 'evt_expired',
      type: 'checkout.session.expired',
      data: {
        object: {
          id: 'cs_1',
          metadata: { user_id: '7', offer: 'SUPPORTER' },
          after_expiration: {
            recovery: { url: 'https://buy.stripe.com/r/abc' },
          },
          recovered_from: null,
          ...overrides,
        },
      },
    });

    it('is handed over for the reminder', async () => {
      const { emit, receive } = setup(expired());
      await receive();
      expect(emit).toHaveBeenCalledWith('billing.checkout-recoverable', {
        payload: { userId: 7, recoveryUrl: 'https://buy.stripe.com/r/abc' },
      });
    });

    it.each([
      ['Stripe gave none', { after_expiration: null }],
      ['the page was itself a reopened one', { recovered_from: 'cs_0' }],
      ['the session names no account', { metadata: {} }],
    ])('is not when %s', async (_, overrides) => {
      const { emit, receive } = setup(expired(overrides));
      await receive();
      expect(emit).not.toHaveBeenCalled();
    });
  });

  describe('a payment Stripe could not take', () => {
    const failed = (billing_reason: string) => ({
      id: 'evt_failed',
      type: 'invoice.payment_failed',
      data: {
        object: {
          id: 'in_1',
          customer: 'cus_1',
          billing_reason,
          attempt_count: 1,
          amount_due: 5000,
          currency: 'eur',
        },
      },
    });

    it('is told to the subscriber when a renewal fails', async () => {
      const { analytics, emit, receive } = setup(
        failed('subscription_cycle'),
        saved,
      );
      await receive();
      expect(analytics.send).toHaveBeenCalledWith(
        7,
        'subscription_payment_failed',
        expect.objectContaining({ attempt: 1, amount: 50 }),
        expect.anything(),
      );
      expect(emit).toHaveBeenCalledWith('billing.payment-failed', {
        payload: { userId: 7, invoiceId: 'in_1' },
      });
    });

    it('is not when it fails on the payment page, in front of them', async () => {
      const { emit, receive } = setup(failed('subscription_create'), saved);
      await receive();
      expect(emit).not.toHaveBeenCalled();
    });

    it('is not for a customer the app does not know', async () => {
      const { emit, receive } = setup(failed('subscription_cycle'));
      await receive();
      expect(emit).not.toHaveBeenCalled();
    });
  });

  it('reports nothing for a session that names no account', async () => {
    const { analytics, receive } = setup({
      id: 'evt_expired',
      type: 'checkout.session.expired',
      data: { object: { id: 'cs_1', metadata: {} } },
    });
    await receive();
    expect(analytics.send).not.toHaveBeenCalled();
  });

  it('reports a payment with the place and the lock that led to it', async () => {
    const { analytics, receive } = setup(
      checkoutCompleted({ source: 'paywall_dialog', feature: 'lab' }),
    );

    await receive();

    expect(analytics.send).toHaveBeenCalledWith(
      7,
      'subscription_started',
      expect.objectContaining({
        offer: 'SUPPORTER',
        amount_cents: 5000,
        interval: 'year',
        provider: 'stripe',
        source: 'paywall_dialog',
        feature: 'lab',
      }),
      expect.objectContaining({ set: { plan: 'SUPPORTER', store: 'stripe' } }),
    );
  });

  it('reports a payment whose session carries no origin', async () => {
    const { analytics, receive } = setup(checkoutCompleted(null));

    await receive();

    expect(analytics.send).toHaveBeenCalledWith(
      7,
      'subscription_started',
      expect.objectContaining({ source: null, feature: null }),
      expect.anything(),
    );
  });

  it('keeps the proof of the terms accepted on the payment page', async () => {
    const { recordTermsAcceptance, receive } = setup(
      checkoutCompleted(null, { terms_of_service: 'accepted' }),
    );

    await receive();

    expect(recordTermsAcceptance).toHaveBeenCalledWith(
      'sub_1',
      new Date('2026-12-01T10:00:00Z'),
    );
  });

  it('records nothing when the app collected the terms itself', async () => {
    const { recordTermsAcceptance, receive } = setup(checkoutCompleted(null));

    await receive();

    expect(recordTermsAcceptance).not.toHaveBeenCalled();
  });

  describe('a one-time payment', () => {
    const oncePaid = (
      overrides: Record<string, unknown> = {},
      type = 'checkout.session.completed',
    ) => ({
      id: 'evt_once',
      type,
      // 2026-12-01T10:00:00Z
      created: 1796119200,
      data: {
        object: {
          id: 'cs_once',
          mode: 'payment',
          payment_status: 'paid',
          customer: 'cus_1',
          subscription: null,
          payment_intent: 'pi_1',
          amount_total: 5000,
          currency: 'eur',
          metadata: {
            kind: 'supporter_once',
            months: '12',
            source: 'campaign_banner',
            terms_of_sale_version: '2026-11-27',
            terms_accepted_at: '2026-12-01T09:59:00.000Z',
          },
          consent: null,
          ...overrides,
        },
      },
    });

    it('adds its months, with the proof of the terms accepted in the app', async () => {
      const { subscriptionService, analytics, receive } = setup(oncePaid());

      await receive();

      expect(subscriptionService.addOncePayment).toHaveBeenCalledWith(
        {
          userId: 7,
          customerId: 'cus_1',
          checkoutSessionId: 'cs_once',
          paymentIntentId: 'pi_1',
          amountCents: 5000,
          currency: 'eur',
          months: 12,
          termsOfSaleVersion: '2026-11-27',
          termsAcceptedAt: new Date('2026-12-01T09:59:00.000Z'),
        },
        new Date('2026-12-01T10:00:00Z'),
      );
      expect(
        subscriptionService.createSubscriptionFromCheckout,
      ).not.toHaveBeenCalled();
      expect(analytics.send).toHaveBeenCalledWith(
        7,
        'subscription_started',
        expect.objectContaining({
          interval: 'once',
          source: 'campaign_banner',
        }),
        expect.anything(),
      );
    });

    it('dates the terms by the event when the payment page asked for them', async () => {
      const { subscriptionService, recordTermsAcceptance, receive } = setup(
        oncePaid({
          metadata: { kind: 'supporter_once', months: '12' },
          consent: { terms_of_service: 'accepted' },
        }),
      );

      await receive();

      expect(subscriptionService.addOncePayment).toHaveBeenCalledWith(
        expect.objectContaining({
          termsAcceptedAt: new Date('2026-12-01T10:00:00Z'),
        }),
        expect.anything(),
      );
      // No subscription to write the proof on
      expect(recordTermsAcceptance).not.toHaveBeenCalled();
    });

    it('waits for a bank debit to settle, then counts it', async () => {
      const pending = setup(oncePaid({ payment_status: 'unpaid' }));
      await pending.receive();
      expect(pending.subscriptionService.addOncePayment).not.toHaveBeenCalled();

      const settled = setup(
        oncePaid({}, 'checkout.session.async_payment_succeeded'),
      );
      await settled.receive();
      expect(settled.subscriptionService.addOncePayment).toHaveBeenCalled();
    });

    it('says nothing twice when Stripe tells of the same session again', async () => {
      const { subscriptionService, analytics, emit, receive } =
        setup(oncePaid());
      subscriptionService.addOncePayment.mockResolvedValue({
        subscription: saved,
        added: false,
      });

      await receive();

      expect(analytics.send).not.toHaveBeenCalled();
      expect(emit).not.toHaveBeenCalled();
    });

    it('confirms by email with the day the support ends', async () => {
      const { emit, receive } = setup(oncePaid());

      await receive();

      expect(emit).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          payload: expect.objectContaining({
            params: expect.objectContaining({
              interval: 'once',
              ends_at: '2027-12-01T10:00:00.000Z',
            }),
          }),
        }),
      );
    });

    it('leaves another payment of the account alone', async () => {
      const { subscriptionService, receive } = setup(
        oncePaid({ metadata: { kind: 'something_else' } }),
      );

      await receive();

      expect(subscriptionService.addOncePayment).not.toHaveBeenCalled();
    });

    const refund = (overrides: Record<string, unknown> = {}) => ({
      id: 'evt_refund',
      type: 'charge.refunded',
      // 2026-12-20T10:00:00Z
      created: 1797760800,
      data: {
        object: {
          id: 'ch_1',
          customer: 'cus_1',
          payment_intent: 'pi_1',
          amount: 5000,
          amount_refunded: 5000,
          refunded: true,
          currency: 'eur',
          ...overrides,
        },
      },
    });

    it('takes its months back when refunded in full', async () => {
      const { subscriptionService, analytics, receive } = setup(refund());
      subscriptionService.refundOncePayment.mockResolvedValue({
        subscription: { ...saved, billingInterval: 'once' },
        ended: true,
      });

      await receive();

      expect(subscriptionService.refundOncePayment).toHaveBeenCalledWith(
        'pi_1',
        new Date('2026-12-20T10:00:00Z'),
      );
      expect(analytics.send).toHaveBeenCalledWith(
        7,
        'subscription_canceled',
        expect.objectContaining({ reason: 'refunded' }),
        expect.objectContaining({ set: { plan: 'FREE' } }),
      );
    });

    it('keeps them on a partial refund', async () => {
      const { subscriptionService, receive } = setup(
        refund({ amount_refunded: 1000, refunded: false }),
      );

      await receive();

      expect(subscriptionService.refundOncePayment).not.toHaveBeenCalled();
    });

    it('does not call a subscription ended when a payment took over since', async () => {
      const { subscriptionService, analytics, receive } = setup({
        id: 'evt_del',
        type: 'customer.subscription.deleted',
        data: { object: { id: 'sub_old', customer: 'cus_1' } },
      });
      subscriptionService.isRunningOncePayment.mockReturnValue(true);

      await receive();

      expect(analytics.send).not.toHaveBeenCalled();
    });
  });
});
