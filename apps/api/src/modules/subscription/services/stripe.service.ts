import { randomInt } from 'node:crypto';
import Stripe from 'stripe';

import {
  BadRequestException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  ApiEnvSchemaType,
  BillingInterval,
  CLUB_PLAN_PRICE_CENTS,
  COACH_TRIAL_DAYS,
  EmailLanguage,
  ONCE_PAYMENT_MONTHS,
  Offer,
  OrganisationBilling,
  OrganisationCurrency,
  RECURRING_INTERVALS,
  RecurringInterval,
  TERMS_OF_SALE_VERSION,
  WEB_OFFERS,
  WebOffer,
  isTierPrice,
  organisationLookupKey,
  organisationStripePrices,
  stripeLookupKey,
  stripePricesOf,
  tierPrices,
} from '@openathlete/shared';

import { checkoutTermsMessage } from './checkout-terms';
import { STRIPE_LOCALES, checkoutSubmitMessage } from './checkout-texts';
import { addUtcMonths } from './once-payment';

/**
 * What led to a checkout, kept in the metadata of the session and of the
 * subscription: the place the offer was shown and the locked feature. The
 * funnels read it on the payment itself, which the server reports for
 * every user, whatever their analytics consent in the browser.
 */
export interface CheckoutTracking {
  source?: string;
  feature?: string;
  /**
   * Who opened the payment page: kept on the session only, so that one
   * left unpaid can be reported for them when Stripe expires it
   */
  userId?: number;
}

/** Proof, on a Stripe subscription, of the terms its customer accepted */
function termsAcceptance(at: Date) {
  return {
    terms_of_sale_version: TERMS_OF_SALE_VERSION,
    terms_accepted_at: at.toISOString(),
  };
}

/**
 * The offers a user buys through Stripe. Each is sold once Stripe has its
 * prices (scripts/stripe/setup-pricing.ts); the Club plan has its own
 * checkout, for the club.
 */
const SOLD_OFFERS: readonly Offer[] = WEB_OFFERS;

/** Every offer whose prices the catalogue holds: a user's, and the club's */
const CATALOG_OFFERS: readonly Offer[] = [...SOLD_OFFERS, Offer.CLUB];

/**
 * The coupon of coaches who come from another platform (made by
 * scripts/stripe/setup-pricing.ts): half price for the first year, on the
 * Coach plans. It has no public code, only personal ones.
 */
export const MIGRATION_COUPON_ID = 'openathlete-migration';

/** Letters and digits nobody misreads in a code typed by hand */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Lookup keys Stripe accepts in one request for prices */
const STRIPE_LOOKUP_KEYS_MAX = 10;

/**
 * Lookup keys in requests Stripe accepts. stripe-mock takes more than ten:
 * only the real Stripe refuses them.
 */
export function lookupKeyChunks(keys: string[]): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < keys.length; i += STRIPE_LOOKUP_KEYS_MAX) {
    chunks.push(keys.slice(i, i + STRIPE_LOOKUP_KEYS_MAX));
  }
  return chunks;
}

/** How long a catalogue with a price missing is kept before asking again */
const INCOMPLETE_CATALOG_TTL_MS = 10 * 60 * 1000;
/** After a failed read, how long the page loads leave Stripe alone */
const CATALOG_RETRY_MS = 60 * 1000;

/**
 * Marks the checkout session of a one-time Supporter payment, in its
 * metadata: the webhook then adds months instead of saving a subscription.
 */
export const ONCE_PAYMENT_KIND = 'supporter_once';

/**
 * Marks the checkout session of a Club plan, in its metadata, with the
 * club's id (`club_id`, also on the subscription): the webhook then saves
 * the plan of the club, not a subscription of the user who paid.
 */
export const CLUB_PLAN_KIND = 'club_plan';

/** The same for an Organisation: a club's plan too, at a tier */
export const ORGANISATION_KIND = 'organisation';

/**
 * Metadata of an Organisation paid monthly: when its 12-month commitment
 * started, in seconds, when not at the start of the subscription
 */
export const COMMITMENT_START_KEY = 'commitment_start';

/** Kinds of checkout a club pays, for the club */
export const CLUB_KINDS: readonly string[] = [
  CLUB_PLAN_KIND,
  ORGANISATION_KIND,
];

/**
 * Marks, in its metadata, the portal configuration of club plans. Bump the
 * value when its features change: the next lookup then creates a new one.
 */
const CLUB_PORTAL_METADATA = { openathlete: 'club_plan_portal' };

/** Stripe's limit for the business name of a customer */
const STRIPE_BUSINESS_NAME_MAX = 150;

/** Whether Stripe refused the session for its payment methods */
function refusedPaymentMethods(error: unknown): boolean {
  return (
    error instanceof Stripe.errors.StripeInvalidRequestError &&
    (error.param?.startsWith('payment_method_types') ||
      /payment method type/i.test(error.message))
  );
}

/** A Supporter price of the Stripe catalogue. */
export interface SupporterStripePrice {
  priceId: string;
  interval: BillingInterval;
  amountCents: number;
}

/** Payment methods the Stripe Dashboard offers and a subscription leaves out */
export const EXCLUDED_PAYMENT_METHODS: Stripe.Checkout.SessionCreateParams.ExcludedPaymentMethodType[] =
  ['paypal', 'klarna', 'amazon_pay', 'revolut_pay'];

@Injectable()
export class StripeService implements OnApplicationBootstrap {
  private readonly logger = new Logger(StripeService.name);
  private readonly client: Stripe | null;
  /**
   * Prices set by STRIPE_PRICE_SUPPORTER_*, from before lookup keys: they
   * stand for the lowest tier when the catalogue has no price for it.
   */
  private readonly legacyPriceIds: Record<
    RecurringInterval,
    string | undefined
  >;
  /** The Supporter prices, by lookup key, found on first use */
  private catalog: Promise<Map<string, SupporterStripePrice>> | null = null;
  /** The last catalogue read, for what must never wait for Stripe */
  private known: {
    prices: Map<string, SupporterStripePrice>;
    /** No price of the offers table was missing */
    complete: boolean;
    at: number;
  } | null = null;
  /** When the catalogue could not be read last, to not ask at every call */
  private catalogFailedAt = 0;
  /** The portal configuration of club plans, found or created once */
  private clubPortal: Promise<string> | null = null;

  constructor(
    private readonly configService: ConfigService<ApiEnvSchemaType, true>,
  ) {
    const secretKey = this.configService.get('STRIPE_SECRET_KEY');
    if (secretKey) {
      // Tests point the client at stripe-mock; production never sets it
      const apiUrl = this.configService.get('STRIPE_API_URL');
      const target = apiUrl ? new URL(apiUrl) : null;
      this.client = new Stripe(secretKey, {
        apiVersion: '2025-11-17.clover',
        ...(target && {
          host: target.hostname,
          port: target.port || undefined,
          protocol: target.protocol.replace(':', '') as 'http' | 'https',
        }),
      });
    } else {
      // Billing is optional: self-hosted instances run without Stripe.
      this.client = null;
      this.logger.warn('STRIPE_SECRET_KEY is not set, billing is disabled');
    }

    this.legacyPriceIds = {
      [BillingInterval.MONTH]: this.configService.get(
        'STRIPE_PRICE_SUPPORTER_MONTHLY',
      ),
      [BillingInterval.YEAR]: this.configService.get(
        'STRIPE_PRICE_SUPPORTER_YEARLY',
      ),
    };
  }

  /** Finds the prices at boot, so a missing one shows in the logs at once. */
  onApplicationBootstrap(): void {
    if (!this.client) return;
    void this.supporterPrices().catch(() => undefined);
  }

  /**
   * The instance sells Supporter subscriptions. Without billing (self-hosted
   * instances) there is nothing to buy, so plan limits do not apply.
   */
  get billingEnabled(): boolean {
    return this.client !== null;
  }

  /**
   * The customer accepts the terms of sale on the Stripe payment page, not
   * in the app. Needs the terms of service URL in the Stripe Dashboard, so
   * it is off until STRIPE_CHECKOUT_TERMS_CONSENT says that is done.
   */
  get termsAtCheckout(): boolean {
    // ConfigService may hand back the raw string of process.env
    return (
      this.billingEnabled &&
      String(this.configService.get('STRIPE_CHECKOUT_TERMS_CONSENT')) === 'true'
    );
  }

  private get stripe(): Stripe {
    if (!this.client) {
      throw new ServiceUnavailableException(
        'Billing is not configured on this instance',
      );
    }
    return this.client;
  }

  /**
   * Create or retrieve a Stripe customer for a user
   */
  async getOrCreateCustomer(
    userId: number,
    email: string,
  ): Promise<Stripe.Customer> {
    // The user's own customer, by its metadata: a club they own has a
    // customer with the same address
    const existingCustomers = await this.stripe.customers.list({
      email,
      limit: 100,
    });
    const own = existingCustomers.data.find(
      (customer) => customer.metadata?.userId === userId.toString(),
    );
    if (own) return own;

    // Create new customer
    const customer = await this.stripe.customers.create({
      email,
      metadata: {
        userId: userId.toString(),
      },
    });

    return customer;
  }

  /**
   * Retrieve a Stripe customer by ID
   */
  async getCustomer(customerId: string): Promise<Stripe.Customer> {
    const customer = await this.stripe.customers.retrieve(customerId);
    if (customer.deleted || !('metadata' in customer)) {
      throw new Error(`Customer not found or deleted: ${customerId}`);
    }
    return customer;
  }

  /**
   * Create a checkout session for an offer: a subscription, or for
   * Supporter a one-time payment that buys ONCE_PAYMENT_MONTHS and never
   * renews. A Coach plan may start with days without a charge
   * (`trialEndsAt`, see coachPlanChargedFrom): Stripe asks for the card and
   * waits.
   */
  async createCheckoutSession(
    customerId: string,
    interval: BillingInterval,
    amountCents: number,
    successUrl: string,
    cancelUrl: string,
    tracking: CheckoutTracking = {},
    language: EmailLanguage = 'EN',
    offer: WebOffer = Offer.SUPPORTER,
    /** The day a Coach plan starts charging, when not at once */
    trialEndsAt?: Date,
    /** For a one-time payment: the day the support will end once paid */
    onceEndsAt?: Date,
  ): Promise<Stripe.Checkout.Session> {
    const price = await this.priceIdFor(offer, interval, amountCents);
    // Stripe refuses empty metadata values: only what is known
    const origin = {
      ...(tracking.source && { source: tracking.source }),
      ...(tracking.feature && { feature: tracking.feature }),
    };
    // What the session sells, read back if it expires unpaid
    const sold = {
      offer,
      interval,
      amount_cents: String(amountCents),
      ...(tracking.userId && { user_id: String(tracking.userId) }),
    };
    // Ticked in the app before coming here, unless the payment page asks:
    // the webhook then records the acceptance once Stripe confirms it
    const accepted = this.termsAtCheckout ? {} : termsAcceptance(new Date());
    const once = interval === BillingInterval.ONCE;
    const coachTrial =
      trialEndsAt && offer !== Offer.SUPPORTER && !once
        ? trialEndsAt
        : undefined;
    const submit = checkoutSubmitMessage(
      language,
      once
        ? {
            kind: 'supporter-once',
            endsAt: onceEndsAt ?? addUtcMonths(new Date(), ONCE_PAYMENT_MONTHS),
          }
        : offer === Offer.COACH
          ? { kind: 'coach', trialEndsAt: coachTrial }
          : offer === Offer.COACH_PRO
            ? { kind: 'coach-pro', trialEndsAt: coachTrial }
            : { kind: 'supporter' },
    );
    const common = {
      customer: customerId,
      // PayPal is off: it renews only with Reference Transactions, never
      // granted, and the PayPal account was restricted on 2026-12-15.
      // Klarna, Amazon Pay and Revolut Pay crowded the page of a
      // subscription whose first days are free: card, wallets and SEPA stay
      excluded_payment_method_types: EXCLUDED_PAYMENT_METHODS,
      line_items: [{ price, quantity: 1 }],
      allow_promotion_codes: true,
      automatic_tax: { enabled: true },
      billing_address_collection: 'auto',
      // The customer exists before Checkout: without this, Stripe refuses
      // automatic tax and tax ids, having nowhere to save what is entered.
      customer_update: { address: 'auto', name: 'auto' },
      tax_id_collection: { enabled: true },
      success_url: successUrl,
      cancel_url: cancelUrl,
      // The page in the account's language, not the browser's
      locale: STRIPE_LOCALES[language],
      custom_text: {
        submit: { message: submit },
        ...(this.termsAtCheckout && {
          terms_of_service_acceptance: {
            message: checkoutTermsMessage(language, once),
          },
        }),
      },
      ...(this.termsAtCheckout && {
        consent_collection: { terms_of_service: 'required' },
      }),
      // Left unpaid, the expired session carries a link that reopens a copy
      // of it for 30 days: the webhook emails it. Stripe sends nothing
      // itself. Not with a Coach trial, whose end the copy would keep even
      // once it is past.
      ...(!coachTrial && {
        after_expiration: {
          recovery: { enabled: true, allow_promotion_codes: true },
        },
      }),
    } satisfies Partial<Stripe.Checkout.SessionCreateParams>;

    if (once) {
      // Read back by the webhook, which has no subscription to look at:
      // what was bought, and the proof of the terms accepted in the app
      const metadata = {
        kind: ONCE_PAYMENT_KIND,
        months: String(ONCE_PAYMENT_MONTHS),
        ...accepted,
        ...origin,
      };
      return await this.stripe.checkout.sessions.create({
        ...common,
        mode: 'payment',
        metadata: { ...metadata, ...sold },
        // Without it a one-time payment has no invoice to show in the app
        invoice_creation: { enabled: true },
        payment_intent_data: { metadata },
      });
    }

    return await this.stripe.checkout.sessions.create({
      ...common,
      mode: 'subscription',
      // Read back by the webhook, for the event of the payment
      metadata: { ...origin, ...sold },
      subscription_data: {
        metadata: { ...accepted, ...origin },
        // Stripe asks for the card now and charges nothing before then
        // A full free period is given in days: from an end date Stripe
        // counts the whole days left and tells "29 days free" for 30
        ...(coachTrial &&
          (Math.abs(
            coachTrial.getTime() -
              Date.now() -
              COACH_TRIAL_DAYS * 24 * 60 * 60 * 1000,
          ) < 60_000
            ? { trial_period_days: COACH_TRIAL_DAYS }
            : { trial_end: Math.floor(coachTrial.getTime() / 1000) })),
      },
    });
  }

  /**
   * Writes on a subscription that its customer accepted the terms of sale
   * in force, at `at`: on the payment page, or when confirming a change.
   */
  async recordTermsAcceptance(subscriptionId: string, at: Date): Promise<void> {
    await this.stripe.subscriptions.update(subscriptionId, {
      metadata: termsAcceptance(at),
    });
  }

  /**
   * Create customer portal session
   */
  async createCustomerPortalSession(
    customerId: string,
    returnUrl: string,
    /** A configuration of its own; the account's default otherwise */
    configuration?: string,
  ): Promise<Stripe.BillingPortal.Session> {
    const session = await this.stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: returnUrl,
      ...(configuration && { configuration }),
    });

    return session;
  }

  /**
   * The portal of club plans: invoices, payment method and billing details
   * only. Changing tier and cancelling happen in the app, which keeps an
   * Organisation's commitment; the account's default portal would let it
   * cancel at the end of any month. Found by its metadata, or created the
   * first time, so that no setting is needed.
   */
  clubPortalConfigurationId(): Promise<string> {
    this.clubPortal ??= this.findOrCreateClubPortal().catch((error) => {
      this.clubPortal = null;
      throw error;
    });
    return this.clubPortal;
  }

  private async findOrCreateClubPortal(): Promise<string> {
    for await (const configuration of this.stripe.billingPortal.configurations.list(
      { active: true, limit: 100 },
    )) {
      if (
        configuration.metadata?.openathlete === CLUB_PORTAL_METADATA.openathlete
      ) {
        return configuration.id;
      }
    }
    const created = await this.stripe.billingPortal.configurations.create({
      name: 'OpenAthlete club plans',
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
      metadata: CLUB_PORTAL_METADATA,
    });
    this.logger.log(`Created the portal configuration of club plans`);
    return created.id;
  }

  /**
   * Get customer invoices
   */
  async getCustomerInvoices(
    customerId: string,
    limit = 10,
  ): Promise<Stripe.Invoice[]> {
    const invoices = await this.stripe.invoices.list({
      customer: customerId,
      limit,
    });

    return invoices.data;
  }

  /**
   * The Supporter prices of the catalogue, by lookup key (created by
   * scripts/stripe/setup-pricing.ts). A failed lookup is retried on the
   * next call instead of being kept.
   */
  supporterPrices(): Promise<Map<string, SupporterStripePrice>> {
    // A price that was missing may have been created since (the catalogue
    // script, run after a deployment): look again now and then
    if (
      this.known &&
      !this.known.complete &&
      Date.now() - this.known.at > INCOMPLETE_CATALOG_TTL_MS
    ) {
      this.known = { ...this.known, at: Date.now() };
      this.catalog = null;
    }
    if (!this.catalog) {
      this.catalog = this.loadSupporterPrices().catch((error: unknown) => {
        this.catalog = null;
        this.catalogFailedAt = Date.now();
        this.logger.error(
          `Could not read the Supporter prices from Stripe: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw new ServiceUnavailableException('STRIPE_PRICES_UNAVAILABLE');
      });
    }
    return this.catalog;
  }

  private async loadSupporterPrices(): Promise<
    Map<string, SupporterStripePrice>
  > {
    const groups = [
      ...CATALOG_OFFERS.map((offer) => stripePricesOf(offer)),
      organisationStripePrices(),
    ];
    const wanted = groups.flat();
    // Stripe takes at most ten lookup keys a request: one request per
    // offer, and more for an offer that has more than ten prices
    const requests = groups.flatMap((prices) =>
      lookupKeyChunks(prices.map((price) => price.lookupKey)),
    );
    const found = (
      await Promise.all(
        requests.map((lookup_keys) =>
          this.stripe.prices.list({ lookup_keys, active: true, limit: 100 }),
        ),
      )
    ).flatMap((page) => page.data);
    const prices = new Map<string, SupporterStripePrice>();
    for (const price of found) {
      const tier = wanted.find((item) => item.lookupKey === price.lookup_key);
      // A price edited by hand that no longer matches its key is not sold
      const sameBilling =
        tier?.interval === BillingInterval.ONCE
          ? price.type === 'one_time'
          : price.recurring?.interval === tier?.interval;
      if (tier && price.unit_amount === tier.amountCents && sameBilling) {
        prices.set(tier.lookupKey, { priceId: price.id, ...tier });
      }
    }
    for (const interval of RECURRING_INTERVALS) {
      const lowest = tierPrices(Offer.SUPPORTER, interval)[0];
      const key = stripeLookupKey(Offer.SUPPORTER, interval, lowest);
      const legacy = this.legacyPriceIds[interval];
      if (!prices.has(key) && legacy) {
        prices.set(key, { priceId: legacy, interval, amountCents: lowest });
      }
    }
    const missing = wanted.filter((price) => !prices.has(price.lookupKey));
    if (missing.length) {
      this.logger.warn(
        `Stripe has no active price for ${missing.map((price) => price.lookupKey).join(', ')}: run scripts/stripe/setup-pricing.ts`,
      );
    }
    this.known = { prices, complete: missing.length === 0, at: Date.now() };
    return prices;
  }

  /**
   * Whether a one-time Supporter payment can be taken: Stripe has its
   * price. Until the catalogue script has run, the app does not offer it.
   * Read on every page load, so it never waits for Stripe: it answers from
   * the last catalogue read, and has it read again when there is none.
   */
  get sellsOncePayment(): boolean {
    if (!this.client) return false;
    // With Stripe down, one attempt a minute is enough
    if (Date.now() - this.catalogFailedAt > CATALOG_RETRY_MS) {
      void this.supporterPrices().catch(() => undefined);
    }
    return tierPrices(Offer.SUPPORTER, BillingInterval.ONCE).some((amount) =>
      this.known?.prices.has(
        stripeLookupKey(Offer.SUPPORTER, BillingInterval.ONCE, amount),
      ),
    );
  }

  /**
   * Whether Coach and Coach Pro can be bought: Stripe has every price of
   * both. Like sellsOncePayment, it answers from the last catalogue read.
   */
  get sellsCoachPlans(): boolean {
    if (!this.client) return false;
    if (Date.now() - this.catalogFailedAt > CATALOG_RETRY_MS) {
      void this.supporterPrices().catch(() => undefined);
    }
    return [Offer.COACH, Offer.COACH_PRO].every((offer) =>
      stripePricesOf(offer).every((price) =>
        this.known?.prices.has(price.lookupKey),
      ),
    );
  }

  /**
   * Whether the Club plan can be paid online: Stripe has its price. Until
   * then a club asks for it by email and pays by bank transfer.
   */
  get sellsClubPlan(): boolean {
    if (!this.client) return false;
    if (Date.now() - this.catalogFailedAt > CATALOG_RETRY_MS) {
      void this.supporterPrices().catch(() => undefined);
    }
    return Boolean(this.known?.prices.has(this.clubPriceKey));
  }

  /**
   * Whether Organisation can be paid online: Stripe has every price of its
   * tiers. Like sellsClubPlan, it answers from the last catalogue read.
   */
  get sellsOrganisation(): boolean {
    if (!this.client) return false;
    if (Date.now() - this.catalogFailedAt > CATALOG_RETRY_MS) {
      void this.supporterPrices().catch(() => undefined);
    }
    return organisationStripePrices().every((price) =>
      this.known?.prices.has(price.lookupKey),
    );
  }

  /** The Stripe price of an Organisation tier, or a 503 until it exists */
  async organisationPriceId(
    maxAthletes: number,
    billing: OrganisationBilling,
  ): Promise<string> {
    const prices = await this.supporterPrices();
    const price = prices.get(organisationLookupKey(maxAthletes, billing));
    if (!price) {
      throw new ServiceUnavailableException('ORGANISATION_UNAVAILABLE');
    }
    return price.priceId;
  }

  private get clubPriceKey(): string {
    return stripeLookupKey(
      Offer.CLUB,
      BillingInterval.YEAR,
      CLUB_PLAN_PRICE_CENTS,
    );
  }

  /**
   * The Stripe price of the Club plan, or a 503 until the catalogue script
   * has created it: asked first, before anything is created in Stripe.
   */
  async clubPlanPriceId(): Promise<string> {
    const prices = await this.supporterPrices();
    const price = prices.get(this.clubPriceKey);
    if (!price) {
      throw new ServiceUnavailableException('CLUB_PLAN_UNAVAILABLE');
    }
    return price.priceId;
  }

  /**
   * The Stripe customer of a club: the association, which the invoices
   * name, not the member who pays. Found again by the club's id, so that a
   * payment given up and started again does not make a second one.
   */
  async getOrCreateClubCustomer(club: {
    clubId: number;
    name: string;
    /** The customer saved with an earlier plan of the club */
    stripeCustomerId?: string | null;
    /** The owner, who gets the invoices */
    email: string;
  }): Promise<string> {
    if (club.stripeCustomerId) return club.stripeCustomerId;
    const sameEmail = await this.stripe.customers.list({
      email: club.email,
      limit: 100,
    });
    const known = sameEmail.data.find(
      (customer) => customer.metadata?.clubId === String(club.clubId),
    );
    if (known) return known.id;
    const customer = await this.stripe.customers.create({
      email: club.email,
      name: club.name,
      // Shown on the payment page, where the owner corrects it to the
      // association's legal name
      business_name: club.name.slice(0, STRIPE_BUSINESS_NAME_MAX),
      // Never `userId`: that is how a user's own customer is recognised
      metadata: { clubId: String(club.clubId) },
    });
    return customer.id;
  }

  /**
   * The payment page of the Club plan: one year, renewed each year, by
   * card or SEPA debit, with the address and the name the invoice needs.
   */
  async createClubCheckoutSession(
    clubId: number,
    customerId: string,
    /** The plan's price, from clubPlanPriceId or organisationPriceId */
    priceId: string,
    /** The owner who pays, for the events */
    userId: number,
    successUrl: string,
    cancelUrl: string,
    language: EmailLanguage = 'EN',
    /** An Organisation tier instead of the Club plan, and its currency */
    organisation?: {
      maxAthletes: number;
      billing: OrganisationBilling;
      currency: OrganisationCurrency;
    },
  ): Promise<Stripe.Checkout.Session> {
    const accepted = this.termsAtCheckout ? {} : termsAcceptance(new Date());
    const metadata = {
      kind: organisation ? ORGANISATION_KIND : CLUB_PLAN_KIND,
      club_id: String(clubId),
      user_id: String(userId),
    };
    const params = (
      methods: Stripe.Checkout.SessionCreateParams.PaymentMethodType[],
    ): Stripe.Checkout.SessionCreateParams => ({
      customer: customerId,
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      // The price holds both amounts (currency_options): the one chosen
      ...(organisation && { currency: organisation.currency }),
      payment_method_types: methods,
      allow_promotion_codes: true,
      automatic_tax: { enabled: true },
      // An invoice to an association carries its address
      billing_address_collection: 'required',
      customer_update: { address: 'auto', name: 'auto' },
      tax_id_collection: { enabled: true },
      // The association's name, asked for by the payment page and saved as
      // the customer's: without it the first invoice would be in the name
      // on the card, the treasurer's
      name_collection: { business: { enabled: true, optional: false } },
      success_url: successUrl,
      cancel_url: cancelUrl,
      locale: STRIPE_LOCALES[language],
      metadata,
      subscription_data: { metadata: { ...metadata, ...accepted } },
      custom_text: {
        submit: {
          message: checkoutSubmitMessage(
            language,
            organisation
              ? {
                  kind: 'organisation',
                  athletes: organisation.maxAthletes,
                  billing: organisation.billing,
                }
              : { kind: 'club' },
          ),
        },
        ...(this.termsAtCheckout && {
          terms_of_service_acceptance: {
            message: checkoutTermsMessage(language, false),
          },
        }),
      },
      ...(this.termsAtCheckout && {
        consent_collection: { terms_of_service: 'required' },
      }),
    });
    try {
      return await this.stripe.checkout.sessions.create(
        params(['card', 'sepa_debit']),
      );
    } catch (error) {
      // SEPA debit is switched on in the Stripe Dashboard: without it the
      // plan is still sold, by card
      if (!refusedPaymentMethods(error)) throw error;
      this.logger.warn(
        'Stripe refused SEPA debit for the Club plan (activate it in the Dashboard): card only',
      );
      return await this.stripe.checkout.sessions.create(params(['card']));
    }
  }

  /** Writes on the club's customer who receives its invoices: its owner */
  async updateClubCustomer(
    customerId: string,
    fields: { email: string },
  ): Promise<void> {
    await this.stripe.customers.update(customerId, fields);
  }

  /**
   * A personal migration code: the migration coupon, once, by this
   * customer only. Typed on the Stripe payment page of a Coach plan.
   */
  async createMigrationCode(customerId: string): Promise<string> {
    // Throws, with Stripe's message, when the catalogue script has not run
    await this.stripe.coupons.retrieve(MIGRATION_COUPON_ID);
    const suffix = Array.from(
      { length: 6 },
      () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
    ).join('');
    const promotion = await this.stripe.promotionCodes.create({
      promotion: { type: 'coupon', coupon: MIGRATION_COUPON_ID },
      code: `BIENVENUE-${suffix}`,
      customer: customerId,
      max_redemptions: 1,
    });
    return promotion.code;
  }

  /** The Stripe price of an offer, at one of its tiers. */
  async priceIdFor(
    offer: Offer,
    interval: BillingInterval,
    amountCents: number,
  ): Promise<string> {
    if (
      !SOLD_OFFERS.includes(offer) ||
      !isTierPrice(offer, interval, amountCents)
    ) {
      throw new BadRequestException('UNKNOWN_TIER');
    }
    const prices = await this.supporterPrices();
    const price = prices.get(stripeLookupKey(offer, interval, amountCents));
    if (!price) {
      throw new ServiceUnavailableException(
        `No Stripe price is configured for ${offer} at ${amountCents / 100} € (${interval})`,
      );
    }
    return price.priceId;
  }

  /**
   * Get subscription by ID
   */
  async getSubscription(
    subscriptionId: string,
  ): Promise<Stripe.Subscription | null> {
    try {
      // The price, and a promotion code's coupon, to show what is paid
      return await this.stripe.subscriptions.retrieve(subscriptionId, {
        expand: ['items.data.price', 'discounts', 'discounts.source.coupon'],
      });
    } catch (error) {
      if (
        error instanceof Stripe.errors.StripeError &&
        error.statusCode === 404
      ) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Cancel subscription at period end
   */
  async cancelSubscriptionAtPeriodEnd(
    subscriptionId: string,
  ): Promise<Stripe.Subscription> {
    return await this.stripe.subscriptions.update(subscriptionId, {
      cancel_at_period_end: true,
    });
  }

  /**
   * Cancel subscription immediately, e.g. when the account is deleted.
   * A subscription Stripe no longer knows is already gone.
   */
  async cancelSubscriptionNow(subscriptionId: string): Promise<void> {
    try {
      await this.stripe.subscriptions.cancel(subscriptionId);
    } catch (error) {
      if (
        error instanceof Stripe.errors.StripeInvalidRequestError &&
        error.code === 'resource_missing'
      ) {
        return;
      }
      throw error;
    }
  }

  /**
   * Resume subscription (remove cancellation)
   */
  async resumeSubscription(
    subscriptionId: string,
    /** Also clears an end set on a date (an Organisation's commitment) */
    clearCancelAt = false,
  ): Promise<Stripe.Subscription> {
    return await this.stripe.subscriptions.update(subscriptionId, {
      cancel_at_period_end: false,
      ...(clearCancelAt && { cancel_at: '' }),
    });
  }

  /** Ends a subscription on a date: the end of an Organisation's commitment */
  async cancelSubscriptionAt(
    subscriptionId: string,
    at: Date,
  ): Promise<Stripe.Subscription> {
    return await this.stripe.subscriptions.update(subscriptionId, {
      cancel_at: Math.floor(at.getTime() / 1000),
    });
  }

  /**
   * Moves a club's plan to another price (an Organisation tier), at once:
   * the unused part is credited and the difference invoiced. Without
   * proration, the new price only bills from the next period.
   */
  async changeClubPlanPrice(
    subscriptionId: string,
    priceId: string,
    acceptedTerms: boolean,
    options: {
      prorate?: boolean;
      /** A new year paid from today, the unused part credited */
      newPeriod?: boolean;
      /** Start of a 12-month commitment paid monthly */
      commitmentStart?: Date;
    } = {},
  ): Promise<Stripe.Subscription> {
    const subscription = await this.getSubscription(subscriptionId);
    if (!subscription) throw new Error('Subscription not found');
    const { prorate = true, newPeriod, commitmentStart } = options;
    return await this.stripe.subscriptions.update(subscriptionId, {
      items: [{ id: subscription.items.data[0].id, price: priceId }],
      proration_behavior: prorate ? 'always_invoice' : 'none',
      ...(newPeriod && { billing_cycle_anchor: 'now' as const }),
      metadata: {
        kind: ORGANISATION_KIND,
        ...(acceptedTerms && termsAcceptance(new Date())),
        ...(commitmentStart && {
          [COMMITMENT_START_KEY]: String(
            Math.floor(commitmentStart.getTime() / 1000),
          ),
        }),
      },
    });
  }

  /**
   * Moves a Supporter subscription to another tier or interval, at once.
   * The unused part of the period is credited and the difference invoiced.
   */
  async changeSubscriptionPrice(
    subscriptionId: string,
    interval: BillingInterval,
    amountCents: number,
    /** The customer confirmed the change under the terms in force */
    acceptedTerms = false,
    /** The offer to move to: its price replaces the current one, prorated */
    offer: WebOffer = Offer.SUPPORTER,
  ): Promise<Stripe.Subscription> {
    const price = await this.priceIdFor(offer, interval, amountCents);
    const subscription = await this.getSubscription(subscriptionId);
    if (!subscription) {
      throw new Error('Subscription not found');
    }

    return await this.stripe.subscriptions.update(subscriptionId, {
      items: [{ id: subscription.items.data[0].id, price }],
      proration_behavior: 'always_invoice',
      ...(acceptedTerms && { metadata: termsAcceptance(new Date()) }),
    });
  }

  /**
   * Verify webhook signature
   */
  verifyWebhookSignature(
    payload: string | Buffer,
    signature: string,
  ): Stripe.Event {
    const webhookSecret = this.configService.get('STRIPE_WEBHOOK_SECRET');
    if (!webhookSecret) {
      throw new ServiceUnavailableException('STRIPE_WEBHOOK_SECRET is not set');
    }

    return this.stripe.webhooks.constructEvent(
      payload,
      signature,
      webhookSecret,
    );
  }
}
