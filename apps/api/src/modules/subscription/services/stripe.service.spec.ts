import { ConfigService } from '@nestjs/config';

import {
  ApiEnvSchemaType,
  BillingInterval,
  Offer,
  TERMS_OF_SALE_VERSION,
  WEB_OFFERS,
  organisationStripePrices,
} from '@openathlete/shared';

import { CheckoutTracking, StripeService } from './stripe.service';

function service(env: Record<string, string> = {}) {
  const stripe = new StripeService({
    get: (key: string) => ({ STRIPE_SECRET_KEY: 'sk_test_fake', ...env })[key],
  } as unknown as ConfigService<ApiEnvSchemaType, true>);
  return stripe;
}

/** What Stripe answers for these lookup keys. */
function catalogue(
  stripe: StripeService,
  prices: {
    id: string;
    lookup_key: string;
    amount: number;
    interval: string;
  }[],
) {
  return jest.spyOn(stripe['stripe'].prices, 'list').mockResolvedValue({
    data: prices.map((price) => ({
      id: price.id,
      lookup_key: price.lookup_key,
      unit_amount: price.amount,
      ...(price.interval === 'once'
        ? { type: 'one_time', recurring: null }
        : { type: 'recurring', recurring: { interval: price.interval } }),
    })),
  } as never);
}

/**
 * A read of the catalogue: one request per offer sold to a user, one for
 * the Club plan, and two for the twelve Organisation prices (ten keys at
 * most each)
 */
const REQUESTS_PER_READ = WEB_OFFERS.length + 1 + 2;

describe('StripeService', () => {
  it('charges tax on an existing customer, at the chosen tier', async () => {
    const stripe = service();
    catalogue(stripe, [
      {
        id: 'price_80',
        lookup_key: 'supporter_8000_year',
        amount: 8000,
        interval: 'year',
      },
    ]);
    const create = jest
      .spyOn(stripe['stripe'].checkout.sessions, 'create')
      .mockResolvedValue({ id: 'cs_1' } as never);

    await stripe.createCheckoutSession(
      'cus_1',
      BillingInterval.YEAR,
      8000,
      'https://app.test/success',
      'https://app.test/cancel',
    );

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: 'cus_1',
        line_items: [{ price: 'price_80', quantity: 1 }],
        automatic_tax: { enabled: true },
        customer_update: { address: 'auto', name: 'auto' },
        tax_id_collection: { enabled: true },
        excluded_payment_method_types: [
          'paypal',
          'klarna',
          'amazon_pay',
          'revolut_pay',
        ],
        // Left unpaid, Stripe hands back a link that reopens the page
        after_expiration: {
          recovery: { enabled: true, allow_promotion_codes: true },
        },
      }),
    );
    expect(create.mock.calls[0][0]).not.toHaveProperty(
      'subscription_data.trial_period_days',
    );
  });

  describe('the payment page', () => {
    const ready = () => {
      const stripe = service();
      catalogue(stripe, [
        {
          id: 'price_s',
          lookup_key: 'supporter_5000_year',
          amount: 5000,
          interval: 'year',
        },
        {
          id: 'price_o',
          lookup_key: 'supporter_5000_once',
          amount: 5000,
          interval: 'once',
        },
        {
          id: 'price_c',
          lookup_key: 'coach_12000_year',
          amount: 12000,
          interval: 'year',
        },
      ]);
      const create = jest
        .spyOn(stripe['stripe'].checkout.sessions, 'create')
        .mockResolvedValue({ id: 'cs_1' } as never);
      return { stripe, create };
    };
    type Params = {
      locale?: string;
      custom_text?: { submit?: { message: string } };
      subscription_data?: { trial_end?: number; trial_period_days?: number };
    };
    const params = (create: jest.SpyInstance) =>
      create.mock.calls[0][0] as Params;

    it('is in the language of the account and says what is bought', async () => {
      const { stripe, create } = ready();
      await stripe.createCheckoutSession(
        'cus_1',
        BillingInterval.YEAR,
        5000,
        'https://ok',
        'https://ko',
        {},
        'DE',
      );
      expect(params(create).locale).toBe('de');
      expect(params(create).custom_text?.submit?.message).toContain(
        'Supporter',
      );
    });

    it('says until when a one-time payment runs, and that it renews nothing', async () => {
      const { stripe, create } = ready();
      // A second payment: its months come after the ones still running
      await stripe.createCheckoutSession(
        'cus_1',
        BillingInterval.ONCE,
        5000,
        'https://ok',
        'https://ko',
        {},
        'FR',
        Offer.SUPPORTER,
        undefined,
        new Date('2028-11-27T10:00:00Z'),
      );
      expect(params(create).locale).toBe('fr');
      expect(params(create).custom_text?.submit?.message).toBe(
        "12 mois de Supporter, jusqu'au 27 novembre 2028, sans abonnement ni renouvellement.",
      );
    });

    it('charges a Coach plan with days without a charge only when they end', async () => {
      const { stripe, create } = ready();
      const endsAt = new Date('2027-12-27T09:30:00Z');
      await stripe.createCheckoutSession(
        'cus_1',
        BillingInterval.YEAR,
        12000,
        'https://ok',
        'https://ko',
        {},
        'FR',
        Offer.COACH,
        endsAt,
      );
      expect(params(create).subscription_data?.trial_end).toBe(
        Math.floor(endsAt.getTime() / 1000),
      );
      expect(params(create).custom_text?.submit?.message).toMatch(
        /^Rien n'est prélevé avant le 27 décembre 2027\. Coach : jusqu'à 15 athlètes/,
      );
      // A reopened copy would keep this end date once it is past
      expect(params(create)).not.toHaveProperty('after_expiration');
    });

    it('gives the full free period in days, so that Stripe tells 30 and not 29', async () => {
      const { stripe, create } = ready();
      await stripe.createCheckoutSession(
        'cus_1',
        BillingInterval.YEAR,
        12000,
        'https://ok',
        'https://ko',
        {},
        'FR',
        Offer.COACH,
        new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      );
      expect(params(create).subscription_data).toMatchObject({
        trial_period_days: 30,
      });
      expect(params(create).subscription_data?.trial_end).toBeUndefined();
    });

    it('charges at once without a trial to keep', async () => {
      const { stripe, create } = ready();
      await stripe.createCheckoutSession(
        'cus_1',
        BillingInterval.YEAR,
        12000,
        'https://ok',
        'https://ko',
        {},
        'EN',
        Offer.COACH,
      );
      expect(params(create).subscription_data?.trial_end).toBeUndefined();
    });
  });

  it('keeps where the offer was shown on the session and the subscription', async () => {
    const stripe = service();
    catalogue(stripe, [
      {
        id: 'price_50',
        lookup_key: 'supporter_5000_year',
        amount: 5000,
        interval: 'year',
      },
    ]);
    const create = jest
      .spyOn(stripe['stripe'].checkout.sessions, 'create')
      .mockResolvedValue({ id: 'cs_1' } as never);
    const checkout = (tracking?: CheckoutTracking) =>
      stripe.createCheckoutSession(
        'cus_1',
        BillingInterval.YEAR,
        5000,
        'https://app.test/success',
        'https://app.test/cancel',
        tracking,
      );

    await checkout({ source: 'paywall_dialog', feature: 'lab' });
    expect(create.mock.calls[0][0]).toMatchObject({
      metadata: { source: 'paywall_dialog', feature: 'lab' },
      subscription_data: {
        metadata: {
          source: 'paywall_dialog',
          feature: 'lab',
          terms_of_sale_version: expect.any(String),
        },
      },
    });

    // Stripe refuses an empty metadata value: what is unknown is left out
    await checkout({ source: 'subscription_settings' });
    await checkout();
    // What is sold is always there, for a session that expires unpaid
    const sold = { offer: 'SUPPORTER', interval: 'year', amount_cents: '5000' };
    expect(create.mock.calls[1][0]).toHaveProperty('metadata', {
      source: 'subscription_settings',
      ...sold,
    });
    expect(create.mock.calls[2][0]).toHaveProperty('metadata', sold);
    // And who opened it, on the session only
    await checkout({ userId: 7 });
    expect(create.mock.calls[3][0]).toHaveProperty('metadata', {
      ...sold,
      user_id: '7',
    });
    expect(
      (create.mock.calls[3][0] as { subscription_data: { metadata: object } })
        .subscription_data.metadata,
    ).not.toHaveProperty('user_id');
  });

  describe('where the terms of sale are accepted', () => {
    const yearly = [
      {
        id: 'price_50',
        lookup_key: 'supporter_5000_year',
        amount: 5000,
        interval: 'year',
      },
    ];
    const checkout = async (stripe: StripeService, language?: 'FR') => {
      catalogue(stripe, yearly);
      const create = jest
        .spyOn(stripe['stripe'].checkout.sessions, 'create')
        .mockResolvedValue({ id: 'cs_1' } as never);
      await stripe.createCheckoutSession(
        'cus_1',
        BillingInterval.YEAR,
        5000,
        'https://app.test/success',
        'https://app.test/cancel',
        { source: 'paywall_dialog' },
        language,
      );
      return create.mock.calls[0][0];
    };

    it('is the app by default: the session carries the proof', async () => {
      const stripe = service();
      expect(stripe.termsAtCheckout).toBe(false);

      const session = await checkout(stripe);

      expect(session).not.toHaveProperty('consent_collection');
      expect(session).toMatchObject({
        subscription_data: {
          metadata: {
            terms_of_sale_version: TERMS_OF_SALE_VERSION,
            terms_accepted_at: expect.any(String),
            source: 'paywall_dialog',
          },
        },
      });
    });

    it('is the payment page with STRIPE_CHECKOUT_TERMS_CONSENT, in the language of the account', async () => {
      const stripe = service({ STRIPE_CHECKOUT_TERMS_CONSENT: 'true' });
      expect(stripe.termsAtCheckout).toBe(true);

      const session = await checkout(stripe, 'FR');

      expect(session).toMatchObject({
        consent_collection: { terms_of_service: 'required' },
        custom_text: {
          terms_of_service_acceptance: {
            message: expect.stringContaining(
              '[conditions générales de vente](https://openathlete.org/fr/terms-of-sale)',
            ),
          },
        },
        // Nothing is accepted yet: the webhook records it
        subscription_data: { metadata: { source: 'paywall_dialog' } },
      });
      expect(session).not.toHaveProperty(
        'subscription_data.metadata.terms_accepted_at',
      );
    });

    it('records an acceptance on the subscription, and with a confirmed change', async () => {
      const stripe = service();
      catalogue(stripe, yearly);
      const update = jest
        .spyOn(stripe['stripe'].subscriptions, 'update')
        .mockResolvedValue({} as never);
      jest
        .spyOn(stripe['stripe'].subscriptions, 'retrieve')
        .mockResolvedValue({ items: { data: [{ id: 'si_1' }] } } as never);

      await stripe.recordTermsAcceptance(
        'sub_1',
        new Date('2026-12-01T10:00:00Z'),
      );
      expect(update).toHaveBeenLastCalledWith('sub_1', {
        metadata: {
          terms_of_sale_version: TERMS_OF_SALE_VERSION,
          terms_accepted_at: '2026-12-01T10:00:00.000Z',
        },
      });

      await stripe.changeSubscriptionPrice('sub_1', BillingInterval.YEAR, 5000);
      expect(update.mock.calls[1][1]).not.toHaveProperty('metadata');
      await stripe.changeSubscriptionPrice(
        'sub_1',
        BillingInterval.YEAR,
        5000,
        true,
      );
      expect(update.mock.calls[2][1]).toMatchObject({
        metadata: { terms_of_sale_version: TERMS_OF_SALE_VERSION },
      });
    });
  });

  describe('a one-time payment', () => {
    const once = {
      id: 'price_once',
      lookup_key: 'supporter_5000_once',
      amount: 5000,
      interval: 'once',
    };
    const pay = (stripe: StripeService) =>
      stripe.createCheckoutSession(
        'cus_1',
        BillingInterval.ONCE,
        5000,
        'https://app.test/success',
        'https://app.test/cancel',
        { source: 'supporter_offer' },
      );

    it('is a payment, with an invoice, that says what it buys', async () => {
      const stripe = service();
      catalogue(stripe, [once]);
      const create = jest
        .spyOn(stripe['stripe'].checkout.sessions, 'create')
        .mockResolvedValue({ id: 'cs_1' } as never);

      await pay(stripe);

      const metadata = {
        kind: 'supporter_once',
        months: '12',
        source: 'supporter_offer',
        terms_of_sale_version: TERMS_OF_SALE_VERSION,
        terms_accepted_at: expect.any(String),
      };
      const params = create.mock.calls[0][0];
      expect(params).toMatchObject({
        mode: 'payment',
        line_items: [{ price: 'price_once', quantity: 1 }],
        invoice_creation: { enabled: true },
        automatic_tax: { enabled: true },
        metadata,
        payment_intent_data: { metadata },
      });
      // Nothing of a subscription: nothing renews
      expect(params).not.toHaveProperty('subscription_data');
      expect(params).toHaveProperty('excluded_payment_method_types', [
        'paypal',
        'klarna',
        'amazon_pay',
        'revolut_pay',
      ]);
      expect(params).toHaveProperty('after_expiration.recovery.enabled', true);
    });

    it('lets the payment page ask for the terms, like a subscription', async () => {
      const stripe = service({ STRIPE_CHECKOUT_TERMS_CONSENT: 'true' });
      catalogue(stripe, [once]);
      const create = jest
        .spyOn(stripe['stripe'].checkout.sessions, 'create')
        .mockResolvedValue({ id: 'cs_1' } as never);

      await pay(stripe);

      const params = create.mock.calls[0][0];
      expect(params).toMatchObject({
        consent_collection: { terms_of_service: 'required' },
      });
      expect(params).not.toHaveProperty('metadata.terms_accepted_at');
    });

    it('is not sold from a recurring price that took its key', async () => {
      const stripe = service();
      catalogue(stripe, [{ ...once, interval: 'year' }]);

      await expect(pay(stripe)).rejects.toThrow(
        'No Stripe price is configured',
      );
    });

    it('is offered only once Stripe has its price, without waiting for it', async () => {
      const stripe = service();
      const list = catalogue(stripe, []);
      // Nothing read yet: not offered, and the answer does not wait
      expect(stripe.sellsOncePayment).toBe(false);
      await stripe.supporterPrices();
      expect(stripe.sellsOncePayment).toBe(false);

      // The catalogue script ran since: found again after a while, no restart
      catalogue(stripe, [once]);
      const now = Date.now();
      const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 11 * 60_000);
      expect(stripe.sellsOncePayment).toBe(false);
      await stripe.supporterPrices();
      expect(stripe.sellsOncePayment).toBe(true);
      // Read at first, then once more: not at every question
      expect(list).toHaveBeenCalledTimes(2 * REQUESTS_PER_READ);
      clock.mockRestore();
    });

    it('is never offered without billing', () => {
      const selfHosted = new StripeService({
        get: () => undefined,
      } as unknown as ConfigService<ApiEnvSchemaType, true>);

      expect(selfHosted.sellsOncePayment).toBe(false);
    });

    it('leaves Stripe alone for a minute after a failed read', async () => {
      const stripe = service();
      const list = jest
        .spyOn(stripe['stripe'].prices, 'list')
        .mockRejectedValue(new Error('Stripe is down') as never);

      expect(stripe.sellsOncePayment).toBe(false);
      await expect(stripe.supporterPrices()).rejects.toThrow();
      expect(stripe.sellsOncePayment).toBe(false);
      expect(stripe.sellsOncePayment).toBe(false);

      expect(list).toHaveBeenCalledTimes(REQUESTS_PER_READ);
    });

    it('has one amount only', async () => {
      const stripe = service();
      catalogue(stripe, [once]);

      await expect(
        stripe.priceIdFor(Offer.SUPPORTER, BillingInterval.ONCE, 8000),
      ).rejects.toThrow('UNKNOWN_TIER');
    });
  });

  it('finds every Supporter tier by lookup key', async () => {
    const stripe = service();
    const list = catalogue(stripe, [
      {
        id: 'price_12',
        lookup_key: 'supporter_1200_month',
        amount: 1200,
        interval: 'month',
      },
    ]);

    await expect(
      stripe.priceIdFor(Offer.SUPPORTER, BillingInterval.MONTH, 1200),
    ).resolves.toBe('price_12');
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({
        lookup_keys: expect.arrayContaining([
          'supporter_500_month',
          'supporter_800_month',
          'supporter_1200_month',
          'supporter_5000_year',
          'supporter_8000_year',
          'supporter_12000_year',
        ]),
      }),
    );
  });

  // Stripe refuses a request naming more than ten lookup keys, which the
  // whole catalogue has: asked at once, no price at all could be read
  it('never asks Stripe for more than ten lookup keys at once', async () => {
    const stripe = service();
    const list = catalogue(stripe, [
      {
        id: 'price_coach',
        lookup_key: 'coach_12000_year',
        amount: 12000,
        interval: 'year',
      },
    ]);

    await expect(
      stripe.priceIdFor(Offer.COACH, BillingInterval.YEAR, 12000),
    ).resolves.toBe('price_coach');
    const asked = list.mock.calls.map(
      ([params]) => (params as { lookup_keys: string[] }).lookup_keys,
    );
    expect(asked.flat().length).toBeGreaterThan(10);
    for (const keys of asked) expect(keys.length).toBeLessThanOrEqual(10);
    expect(asked.flat()).toEqual(
      expect.arrayContaining([
        'supporter_5000_once',
        'coach_1200_month',
        'coach_pro_29000_year',
      ]),
    );
  });

  it('keeps the prices of STRIPE_PRICE_SUPPORTER_* as the lowest tier', async () => {
    const stripe = service({
      STRIPE_PRICE_SUPPORTER_MONTHLY: 'price_old_month',
      STRIPE_PRICE_SUPPORTER_YEARLY: 'price_old_year',
    });
    catalogue(stripe, []);

    await expect(
      stripe.priceIdFor(Offer.SUPPORTER, BillingInterval.MONTH, 500),
    ).resolves.toBe('price_old_month');
    await expect(
      stripe.priceIdFor(Offer.SUPPORTER, BillingInterval.YEAR, 5000),
    ).resolves.toBe('price_old_year');
    await expect(
      stripe.priceIdFor(Offer.SUPPORTER, BillingInterval.YEAR, 8000),
    ).rejects.toThrow('No Stripe price');
  });

  it('refuses an offer a user does not buy here', async () => {
    const stripe = service();
    const list = catalogue(stripe, []);

    // The Club plan is the club's, with its own checkout
    await expect(
      stripe.priceIdFor(Offer.CLUB, BillingInterval.YEAR, 15000),
    ).rejects.toThrow('UNKNOWN_TIER');
    expect(list).not.toHaveBeenCalled();
  });

  it('makes a personal migration code: once, for one customer, on the coupon', async () => {
    const stripe = service();
    jest
      .spyOn(stripe['stripe'].coupons, 'retrieve')
      .mockResolvedValue({ id: 'openathlete-migration' } as never);
    const create = jest
      .spyOn(stripe['stripe'].promotionCodes, 'create')
      .mockImplementation(((params: { code: string }) =>
        Promise.resolve({ code: params.code })) as never);

    const code = await stripe.createMigrationCode('cus_7');

    expect(code).toMatch(/^BIENVENUE-[A-HJ-NP-Z2-9]{6}$/);
    expect(create).toHaveBeenCalledWith({
      promotion: { type: 'coupon', coupon: 'openathlete-migration' },
      code,
      customer: 'cus_7',
      max_redemptions: 1,
    });
  });

  it('makes no code when the coupon is missing', async () => {
    const stripe = service();
    jest
      .spyOn(stripe['stripe'].coupons, 'retrieve')
      .mockRejectedValue(new Error('No such coupon') as never);
    const create = jest.spyOn(stripe['stripe'].promotionCodes, 'create');
    await expect(stripe.createMigrationCode('cus_7')).rejects.toThrow(
      'No such coupon',
    );
    expect(create).not.toHaveBeenCalled();
  });

  describe('the Club plan', () => {
    const CLUB_PRICE = {
      id: 'price_club',
      lookup_key: 'club_15000_year',
      amount: 15000,
      interval: 'year',
    };

    const sessionsOf = (stripe: StripeService) =>
      jest
        .spyOn(stripe['stripe'].checkout.sessions, 'create')
        .mockResolvedValue({ id: 'cs_club', url: 'https://pay' } as never);

    it('is sold once Stripe has its price', async () => {
      const stripe = service();
      catalogue(stripe, []);
      expect(stripe.sellsClubPlan).toBe(false);
      await expect(stripe.clubPlanPriceId()).rejects.toThrow(
        'CLUB_PLAN_UNAVAILABLE',
      );

      const ready = service();
      catalogue(ready, [CLUB_PRICE]);
      await expect(ready.clubPlanPriceId()).resolves.toBe('price_club');
      expect(ready.sellsClubPlan).toBe(true);
    });

    it('is paid by card or SEPA debit, for a year, in the name of the association', async () => {
      const stripe = service();
      const create = sessionsOf(stripe);

      await stripe.createClubCheckoutSession(
        12,
        'cus_club',
        'price_club',
        7,
        'https://app/ok',
        'https://app/back',
        'FR',
      );

      const [params] = create.mock.calls[0];
      expect(params).toMatchObject({
        customer: 'cus_club',
        mode: 'subscription',
        line_items: [{ price: 'price_club', quantity: 1 }],
        payment_method_types: ['card', 'sepa_debit'],
        billing_address_collection: 'required',
        tax_id_collection: { enabled: true },
        // Without it the first invoice is in the name on the card
        name_collection: { business: { enabled: true, optional: false } },
        // How the webhook knows the payment is a club's, and which
        metadata: { kind: 'club_plan', club_id: '12', user_id: '7' },
        subscription_data: {
          metadata: {
            kind: 'club_plan',
            club_id: '12',
            terms_of_sale_version: TERMS_OF_SALE_VERSION,
          },
        },
      });
    });

    it('sells Organisation once Stripe has the price of every tier', async () => {
      const prices = organisationStripePrices().map((price) => ({
        id: `price_${price.lookupKey}`,
        lookup_key: price.lookupKey,
        amount: price.amountCents,
        interval: price.interval,
      }));
      const partial = service();
      catalogue(partial, prices.slice(1));
      await expect(partial.organisationPriceId(150, 'monthly')).rejects.toThrow(
        'ORGANISATION_UNAVAILABLE',
      );
      expect(partial.sellsOrganisation).toBe(false);

      const ready = service();
      catalogue(ready, prices);
      await expect(ready.organisationPriceId(300, 'flexible')).resolves.toBe(
        'price_organisation_300_flexible',
      );
      expect(ready.sellsOrganisation).toBe(true);
    });

    it('takes an Organisation in the currency chosen, with its commitment', async () => {
      const stripe = service();
      const create = sessionsOf(stripe);
      await stripe.createClubCheckoutSession(
        12,
        'cus_club',
        'price_org',
        7,
        'a',
        'b',
        'EN',
        { maxAthletes: 300, billing: 'monthly', currency: 'usd' },
      );
      const [params] = create.mock.calls[0];
      expect(params).toMatchObject({
        currency: 'usd',
        automatic_tax: { enabled: true },
        tax_id_collection: { enabled: true },
        billing_address_collection: 'required',
        metadata: { kind: 'organisation', club_id: '12' },
        subscription_data: { metadata: { kind: 'organisation' } },
      });
      const message = (
        params as { custom_text?: { submit?: { message: string } } }
      ).custom_text?.submit?.message;
      expect(message).toContain('up to 300 athletes');
      expect(message).toContain('12-month commitment');
    });

    it('is in the language of the owner and says what the club gets', async () => {
      const stripe = service();
      const create = sessionsOf(stripe);
      await stripe.createClubCheckoutSession(
        12,
        'cus',
        'price',
        7,
        'a',
        'b',
        'IT',
      );
      const [sent] = create.mock.calls[0] as [
        { locale?: string; custom_text?: { submit?: { message: string } } },
      ];
      expect(sent.locale).toBe('it');
      expect(sent.custom_text?.submit?.message).toContain('fino a 150 atleti');
    });

    it('is still sold by card where SEPA debit is not activated', async () => {
      const stripe = service();
      const refused = Object.assign(
        new (jest.requireActual('stripe').errors.StripeInvalidRequestError)({
          message:
            'The payment method type "sepa_debit" is invalid. Please ensure the provided type is activated in your dashboard',
          param: 'payment_method_types',
        }),
      );
      const create = jest
        .spyOn(stripe['stripe'].checkout.sessions, 'create')
        .mockRejectedValueOnce(refused as never)
        .mockResolvedValue({ id: 'cs_club', url: 'https://pay' } as never);

      await stripe.createClubCheckoutSession(
        12,
        'cus_club',
        'price_club',
        7,
        'https://app/ok',
        'https://app/back',
      );

      expect(create).toHaveBeenCalledTimes(2);
      expect(create.mock.calls[1][0]).toMatchObject({
        payment_method_types: ['card'],
      });
    });

    it('does not hide another refusal of Stripe behind the fallback', async () => {
      const stripe = service();
      const create = jest
        .spyOn(stripe['stripe'].checkout.sessions, 'create')
        .mockRejectedValue(new Error('Stripe is down') as never);
      await expect(
        stripe.createClubCheckoutSession(12, 'cus', 'price', 7, 'a', 'b'),
      ).rejects.toThrow('Stripe is down');
      expect(create).toHaveBeenCalledTimes(1);
    });

    it('asks for the terms on the payment page when they are accepted there', async () => {
      const stripe = service({ STRIPE_CHECKOUT_TERMS_CONSENT: 'true' });
      const create = sessionsOf(stripe);
      await stripe.createClubCheckoutSession(12, 'cus', 'price', 7, 'a', 'b');
      const [params] = create.mock.calls[0];
      expect(params).toMatchObject({
        consent_collection: { terms_of_service: 'required' },
      });
      expect(
        (params as { subscription_data: { metadata: object } })
          .subscription_data.metadata,
      ).not.toHaveProperty('terms_of_sale_version');
    });

    it('has its own customer, named after the club and found again by its id', async () => {
      const stripe = service();
      const list = jest
        .spyOn(stripe['stripe'].customers, 'list')
        .mockResolvedValue({
          // The owner's own customer has the same address
          data: [{ id: 'cus_user', metadata: { userId: '7' } }],
        } as never);
      const create = jest
        .spyOn(stripe['stripe'].customers, 'create')
        .mockResolvedValue({ id: 'cus_new' } as never);
      const club = { clubId: 12, name: 'Lakeside Runners', email: 'o@x.io' };

      await expect(stripe.getOrCreateClubCustomer(club)).resolves.toBe(
        'cus_new',
      );
      expect(create).toHaveBeenCalledWith({
        email: 'o@x.io',
        name: 'Lakeside Runners',
        business_name: 'Lakeside Runners',
        metadata: { clubId: '12' },
      });

      // A payment given up and started again does not make a second one
      list.mockResolvedValue({
        data: [
          { id: 'cus_user', metadata: { userId: '7' } },
          { id: 'cus_club', metadata: { clubId: '12' } },
        ],
      } as never);
      await expect(stripe.getOrCreateClubCustomer(club)).resolves.toBe(
        'cus_club',
      );
      // Nor does the customer saved with an earlier plan
      await expect(
        stripe.getOrCreateClubCustomer({
          ...club,
          stripeCustomerId: 'cus_old',
        }),
      ).resolves.toBe('cus_old');
      expect(create).toHaveBeenCalledTimes(1);
    });

    it("never takes a club's customer for the user's own", async () => {
      const stripe = service();
      jest.spyOn(stripe['stripe'].customers, 'list').mockResolvedValue({
        data: [
          { id: 'cus_club', metadata: { clubId: '12' } },
          { id: 'cus_user', metadata: { userId: '7' } },
        ],
      } as never);
      const create = jest.spyOn(stripe['stripe'].customers, 'create');
      await expect(
        stripe.getOrCreateCustomer(7, 'o@x.io'),
      ).resolves.toMatchObject({ id: 'cus_user' });
      expect(create).not.toHaveBeenCalled();
    });

    describe('its portal', () => {
      /** The active configurations Stripe lists, page after page */
      const configurations = (stripe: StripeService, found: object[]) =>
        jest
          .spyOn(stripe['stripe'].billingPortal.configurations, 'list')
          .mockImplementation(
            () =>
              (async function* () {
                yield* found;
              })() as never,
          );

      it('is created once, without cancelling nor changing tier', async () => {
        const stripe = service();
        const list = configurations(stripe, [
          { id: 'bpc_default', metadata: {} },
        ]);
        const create = jest
          .spyOn(stripe['stripe'].billingPortal.configurations, 'create')
          .mockResolvedValue({ id: 'bpc_club' } as never);

        await expect(stripe.clubPortalConfigurationId()).resolves.toBe(
          'bpc_club',
        );
        await expect(stripe.clubPortalConfigurationId()).resolves.toBe(
          'bpc_club',
        );
        expect(list).toHaveBeenCalledTimes(1);
        expect(create).toHaveBeenCalledTimes(1);
        expect(create).toHaveBeenCalledWith(
          expect.objectContaining({
            features: {
              invoice_history: { enabled: true },
              payment_method_update: { enabled: true },
              customer_update: {
                enabled: true,
                allowed_updates: ['address', 'tax_id', 'name'],
              },
              subscription_cancel: { enabled: false },
              subscription_update: { enabled: false },
            },
            metadata: { openathlete: 'club_plan_portal' },
          }),
        );
      });

      it('is found again by its metadata, and asked again after a failure', async () => {
        const stripe = service();
        const list = jest
          .spyOn(stripe['stripe'].billingPortal.configurations, 'list')
          .mockImplementationOnce(() => {
            throw new Error('Stripe is down');
          });
        await expect(stripe.clubPortalConfigurationId()).rejects.toThrow(
          'Stripe is down',
        );
        list.mockRestore();
        configurations(stripe, [
          { id: 'bpc_default', metadata: {} },
          { id: 'bpc_club', metadata: { openathlete: 'club_plan_portal' } },
        ]);
        const create = jest.spyOn(
          stripe['stripe'].billingPortal.configurations,
          'create',
        );
        await expect(stripe.clubPortalConfigurationId()).resolves.toBe(
          'bpc_club',
        );
        expect(create).not.toHaveBeenCalled();
      });

      it('opens on that configuration', async () => {
        const stripe = service();
        const create = jest
          .spyOn(stripe['stripe'].billingPortal.sessions, 'create')
          .mockResolvedValue({ url: 'https://billing.test' } as never);
        await stripe.createCustomerPortalSession(
          'cus_club',
          'https://app.test',
          'bpc_club',
        );
        expect(create).toHaveBeenCalledWith({
          customer: 'cus_club',
          return_url: 'https://app.test',
          configuration: 'bpc_club',
        });
      });
    });
  });

  it('refuses amounts that are not a tier', async () => {
    const stripe = service();
    const list = catalogue(stripe, []);

    await expect(
      stripe.priceIdFor(Offer.SUPPORTER, BillingInterval.MONTH, 700),
    ).rejects.toThrow('UNKNOWN_TIER');
    expect(list).not.toHaveBeenCalled();
  });

  it('ignores a price whose amount no longer matches its key', async () => {
    const stripe = service();
    catalogue(stripe, [
      {
        id: 'price_edited',
        lookup_key: 'supporter_800_month',
        amount: 900,
        interval: 'month',
      },
    ]);

    await expect(
      stripe.priceIdFor(Offer.SUPPORTER, BillingInterval.MONTH, 800),
    ).rejects.toThrow('No Stripe price');
  });

  it('asks Stripe again after a failed lookup', async () => {
    const stripe = service();
    let down = true;
    const list = jest
      .spyOn(stripe['stripe'].prices, 'list')
      .mockImplementation((async () => {
        if (down) throw new Error('network');
        return {
          data: [
            {
              id: 'price_8',
              lookup_key: 'supporter_800_month',
              unit_amount: 800,
              recurring: { interval: 'month' },
            },
          ],
        };
      }) as never);

    await expect(
      stripe.priceIdFor(Offer.SUPPORTER, BillingInterval.MONTH, 800),
    ).rejects.toThrow('STRIPE_PRICES_UNAVAILABLE');
    down = false;
    await expect(
      stripe.priceIdFor(Offer.SUPPORTER, BillingInterval.MONTH, 800),
    ).resolves.toBe('price_8');
    expect(list).toHaveBeenCalledTimes(2 * REQUESTS_PER_READ);
  });

  it('moves a subscription to another tier with proration', async () => {
    const stripe = service();
    catalogue(stripe, [
      {
        id: 'price_12',
        lookup_key: 'supporter_12000_year',
        amount: 12000,
        interval: 'year',
      },
    ]);
    jest.spyOn(stripe, 'getSubscription').mockResolvedValue({
      items: { data: [{ id: 'si_1' }] },
    } as never);
    const update = jest
      .spyOn(stripe['stripe'].subscriptions, 'update')
      .mockResolvedValue({} as never);

    await stripe.changeSubscriptionPrice('sub_1', BillingInterval.YEAR, 12000);

    expect(update).toHaveBeenCalledWith('sub_1', {
      items: [{ id: 'si_1', price: 'price_12' }],
      proration_behavior: 'always_invoice',
    });
  });
});
