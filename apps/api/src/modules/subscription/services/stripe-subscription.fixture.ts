import Stripe from 'stripe';

/** A Coach Pro subscription as Stripe reports it, in its free days unless said */
export function coachProOnStripe(
  overrides: Partial<Stripe.Subscription> = {},
): Stripe.Subscription {
  const trialEnd = Math.floor(Date.now() / 1000) + 11 * 86_400;
  return {
    id: 'sub_coach',
    customer: 'cus_coach',
    status: 'trialing',
    cancel_at_period_end: false,
    trial_end: trialEnd,
    items: {
      data: [
        {
          current_period_end: trialEnd,
          price: {
            lookup_key: 'coach_pro_29000_year',
            unit_amount: 29000,
            currency: 'eur',
            recurring: { interval: 'year' },
          },
        },
      ],
    },
    ...overrides,
  } as unknown as Stripe.Subscription;
}
