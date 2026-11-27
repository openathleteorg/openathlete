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
function setup(event: { id: string; type: string; data: { object: unknown } }) {
  const analytics = { send: jest.fn() };
  const subscriptionService = {
    createSubscriptionFromCheckout: jest.fn().mockResolvedValue(saved),
  };
  const controller = new StripeWebhookController(
    {
      verifyWebhookSignature: () => event,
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
    subscriptionService,
    receive: () =>
      controller.handleWebhook({ rawBody: Buffer.from('{}') } as never, 'sig'),
  };
}

const checkoutCompleted = (metadata: Record<string, string> | null) => ({
  id: 'evt_1',
  type: 'checkout.session.completed',
  data: {
    object: {
      id: 'cs_1',
      mode: 'subscription',
      customer: 'cus_1',
      subscription: 'sub_1',
      metadata,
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
});
