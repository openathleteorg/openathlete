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
function setup(event: {
  id: string;
  type: string;
  created?: number;
  data: { object: unknown };
}) {
  const analytics = { send: jest.fn() };
  const recordTermsAcceptance = jest.fn();
  const subscriptionService = {
    createSubscriptionFromCheckout: jest.fn().mockResolvedValue(saved),
  };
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
    { user: { findUnique: jest.fn().mockResolvedValue(null) } } as never,
    { emit: jest.fn() } as never,
    { get: () => 'https://app.test' } as never,
    analytics as never,
  );
  return {
    analytics,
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
});
