import {
  BillingInterval,
  RECURRING_INTERVALS,
  RecurringInterval,
} from './subscription.types';

/**
 * Every offer of the hosted instance, sold or not yet. This table is the
 * only source of prices and limits: the API enforces it, the app and the
 * website display it, and texts receive its values as parameters.
 *
 * Prices are in euro cents, VAT included. Yearly prices cost ten months.
 * The Organisation offer is the exception: sold to businesses, its prices
 * (ORGANISATION_TIERS) are before VAT, which Stripe Tax adds at checkout.
 */
export enum Offer {
  FREE = 'FREE',
  SUPPORTER = 'SUPPORTER',
  COACH = 'COACH',
  COACH_PRO = 'COACH_PRO',
  CLUB = 'CLUB',
  CLUB_PLUS = 'CLUB_PLUS',
  /**
   * A coaching structure: its coaches follow its athletes individually
   * without it counting in their own limit. Priced by ORGANISATION_TIERS
   */
  ORGANISATION = 'ORGANISATION',
  /** Supporter rights a coach gives one of their athletes */
  COACH_SEAT = 'COACH_SEAT',
}

export interface OfferEntitlements {
  offer: Offer;
  /** Sold at checkout today; the others are declared for what comes next */
  onSale: boolean;
  /**
   * Price of each tier, per billing interval. Tiers of one offer have the
   * same content: a higher one is a bigger contribution. An interval the
   * offer is not sold at is left out. Null when free.
   */
  prices: Partial<Record<BillingInterval, readonly number[]>> | null;
  /** Index of the tier a checkout without an amount gets: the lowest */
  featuredTier: number;
  /** Athletes followed individually, in a club or not; null: unlimited */
  maxCoachedAthletes: number | null;
  /** Coaches the subscription covers; null: unlimited or not applicable */
  includedCoaches: number | null;
  /** Price of each coach beyond the included ones; null: none sold */
  extraCoachPrices: Record<RecurringInterval, number> | null;
  /** Athlete members of a club on this offer; null: unlimited */
  maxClubAthletes: number | null;
  /** Staff (owners, admins, coaches, assistants) of such a club; null: unlimited */
  maxClubStaff: number | null;
  /** AI on the instance keys, within a weekly allowance */
  hostedAi: boolean;
  /** AI review of the training week (not built yet) */
  weeklyReview: boolean;
  /** AI race analyses (not built yet) */
  raceAnalysis: boolean;
  /** Supporter perks of FEATURES: the Lab, comparisons, clubs, images, themes, early access */
  supporterPerks: boolean;
  /** Advanced coach tools of FEATURES; in a club, the owner's rights count */
  coachTools: boolean;
}

const free: OfferEntitlements = {
  offer: Offer.FREE,
  onSale: false,
  prices: null,
  featuredTier: 0,
  maxCoachedAthletes: 5,
  includedCoaches: 1,
  extraCoachPrices: null,
  // A club is free for any owner up to these: beyond, the Club plan
  maxClubAthletes: 30,
  maxClubStaff: 3,
  hostedAi: false,
  weeklyReview: false,
  raceAnalysis: false,
  supporterPerks: false,
  coachTools: false,
};

export const OFFERS: Record<Offer, OfferEntitlements> = {
  [Offer.FREE]: free,
  [Offer.SUPPORTER]: {
    ...free,
    offer: Offer.SUPPORTER,
    onSale: true,
    prices: {
      [BillingInterval.MONTH]: [500, 800, 1200],
      [BillingInterval.YEAR]: [5000, 8000, 12000],
      // The price of a year, for ONCE_PAYMENT_MONTHS without a subscription
      [BillingInterval.ONCE]: [5000],
    },
    featuredTier: 0,
    // Supporter is the athlete's offer: coaching beyond the free limit,
    // and the coach tools, are what Coach and Coach Pro sell. Whoever
    // subscribed before they went on sale keeps both (legacy coaching)
    hostedAi: true,
    weeklyReview: true,
    raceAnalysis: true,
    supporterPerks: true,
  },
  [Offer.COACH]: {
    ...free,
    offer: Offer.COACH,
    onSale: true,
    prices: {
      [BillingInterval.MONTH]: [1200],
      [BillingInterval.YEAR]: [12000],
    },
    maxCoachedAthletes: 15,
    hostedAi: true,
    weeklyReview: true,
    raceAnalysis: true,
    supporterPerks: true,
    coachTools: true,
  },
  [Offer.COACH_PRO]: {
    ...free,
    offer: Offer.COACH_PRO,
    onSale: true,
    prices: {
      [BillingInterval.MONTH]: [2900],
      [BillingInterval.YEAR]: [29000],
    },
    maxCoachedAthletes: null,
    hostedAi: true,
    weeklyReview: true,
    raceAnalysis: true,
    supporterPerks: true,
    coachTools: true,
  },
  // Paid by the club, for the club (club_subscription): never the plan of
  // a user. By the year only: a club votes its budget by season
  [Offer.CLUB]: {
    ...free,
    offer: Offer.CLUB,
    prices: {
      [BillingInterval.YEAR]: [15000],
    },
    maxClubAthletes: 150,
    maxClubStaff: null,
    // For the club's staff, in the club; the athletes get nothing more
    coachTools: true,
  },
  // Beyond the Club plan: agreed by hand, at no listed price
  [Offer.CLUB_PLUS]: {
    ...free,
    offer: Offer.CLUB_PLUS,
    prices: null,
    maxClubAthletes: null,
    maxClubStaff: null,
    coachTools: true,
  },
  // Paid by the club, like the Club plan, at the tier of its athletes
  // (ORGANISATION_TIERS): the limit of athletes is the tier's
  [Offer.ORGANISATION]: {
    ...free,
    offer: Offer.ORGANISATION,
    prices: null,
    maxClubAthletes: null,
    maxClubStaff: null,
    coachTools: true,
  },
  [Offer.COACH_SEAT]: {
    ...free,
    offer: Offer.COACH_SEAT,
    prices: {
      [BillingInterval.MONTH]: [300],
      [BillingInterval.YEAR]: [3000],
    },
    hostedAi: true,
    weeklyReview: true,
    raceAnalysis: true,
    supporterPerks: true,
  },
};

/**
 * Founders subscribed before the tiered pricing: they keep their price and
 * their rights (unlimited coached athletes, the coach tools), and get every
 * Supporter perk.
 */
export const FOUNDER_ENTITLEMENTS: OfferEntitlements = {
  ...OFFERS[Offer.SUPPORTER],
  maxCoachedAthletes: null,
  coachTools: true,
};

/** The rights of a subscriber, founders included. */
export function entitlementsOf(
  offer: Offer,
  isFounder = false,
): OfferEntitlements {
  return isFounder && offer === Offer.SUPPORTER
    ? FOUNDER_ENTITLEMENTS
    : OFFERS[offer];
}

/** Days of the Coach trial: free, without a card, once per account */
export const COACH_TRIAL_DAYS = 30;

/**
 * What a Coach trial gives: the Coach offer, without the AI on the
 * instance keys, which a trial anyone can start does not pay for.
 */
export const COACH_TRIAL_ENTITLEMENTS: OfferEntitlements = {
  ...OFFERS[Offer.COACH],
  hostedAi: false,
  weeklyReview: false,
  raceAnalysis: false,
};

/**
 * Days of the coach tools preview: given once, at a coach's first athlete,
 * to someone who never had the coach tools. It gives the coach tools only,
 * not the Coach trial's athletes, and leaves that trial to take later.
 */
export const COACH_TOOLS_PREVIEW_DAYS = 30;

export interface SubscriberRights {
  /** The offer paid for and running; FREE otherwise */
  offer: Offer;
  isFounder?: boolean;
  /**
   * Subscribed before Coach went on sale, when Supporter gave unlimited
   * coached athletes and the coach tools: kept for as long as that
   * subscription runs
   */
  legacyCoaching?: boolean;
  /** A Coach trial is running */
  coachTrial?: boolean;
  /** The coach tools preview is running */
  coachToolsPreview?: boolean;
}

/**
 * The rights someone has now: the most generous of what they pay for, of a
 * Coach trial that runs, and of what an earlier subscription keeps. A
 * right is never lowered by another source.
 */
export function effectiveEntitlements({
  offer,
  isFounder = false,
  legacyCoaching = false,
  coachTrial = false,
  coachToolsPreview = false,
}: SubscriberRights): OfferEntitlements {
  let rights = entitlementsOf(offer, isFounder);
  // Kept by a subscription that runs, never by a free account, and whatever
  // offer it moves to: a founder who takes Coach still coaches without limit
  if ((legacyCoaching || isFounder) && offer !== Offer.FREE) {
    rights = { ...rights, maxCoachedAthletes: null, coachTools: true };
  }
  if (coachTrial) {
    const trial = COACH_TRIAL_ENTITLEMENTS;
    rights = {
      ...rights,
      maxCoachedAthletes:
        rights.maxCoachedAthletes === null || trial.maxCoachedAthletes === null
          ? null
          : Math.max(rights.maxCoachedAthletes, trial.maxCoachedAthletes),
      supporterPerks: rights.supporterPerks || trial.supporterPerks,
      coachTools: rights.coachTools || trial.coachTools,
    };
  }
  if (coachToolsPreview) rights = { ...rights, coachTools: true };
  return rights;
}

/** Offers sold as a subscription on the web, cheapest first */
export const WEB_OFFERS = [
  Offer.SUPPORTER,
  Offer.COACH,
  Offer.COACH_PRO,
] as const;
export type WebOffer = (typeof WEB_OFFERS)[number];

/** Tier prices of an offer for an interval; empty when free. */
export function tierPrices(
  offer: Offer,
  interval: BillingInterval,
): readonly number[] {
  return OFFERS[offer].prices?.[interval] ?? [];
}

/** The default tier price of an offer for an interval. */
export function featuredPrice(
  offer: Offer,
  interval: BillingInterval,
): number | null {
  const prices = tierPrices(offer, interval);
  return prices[OFFERS[offer].featuredTier] ?? prices[0] ?? null;
}

export function isTierPrice(
  offer: Offer,
  interval: BillingInterval,
  amountCents: number,
): boolean {
  return tierPrices(offer, interval).includes(amountCents);
}

/** Months the yearly price covers (the other two are free). */
export const MONTHS_PAID_PER_YEAR = 10;

/**
 * The reference monthly price of an offer, in euros: its cheapest yearly
 * tier over twelve months, plus the extra coaches. The hosted AI allowance
 * is a share of it, so every tier of an offer gets the same allowance.
 */
export function referenceMonthlyPriceEur(
  offer: Offer,
  extraCoaches = 0,
): number {
  const entitlements = OFFERS[offer];
  const yearly = entitlements.prices?.[BillingInterval.YEAR]?.[0] ?? 0;
  const extra =
    (entitlements.extraCoachPrices?.[BillingInterval.YEAR] ?? 0) *
    Math.max(0, extraCoaches);
  return (yearly + extra) / 100 / 12;
}

/**
 * Stable Stripe lookup key of an offer's price, so that the API and the
 * setup script find prices without one environment variable each.
 */
export function stripeLookupKey(
  offer: Offer,
  interval: BillingInterval,
  amountCents: number,
): string {
  return `${offer.toLowerCase()}_${amountCents}_${interval}`;
}

/** A price of the Stripe catalogue, as the offers table wants it */
export interface StripePriceSpec {
  lookupKey: string;
  /** ONCE: a one-time price; otherwise a recurring one */
  interval: BillingInterval;
  amountCents: number;
}

/** Every price of an offer in the Stripe catalogue, with its lookup key. */
export function stripePricesOf(offer: Offer): StripePriceSpec[] {
  return Object.values(BillingInterval).flatMap((interval) =>
    tierPrices(offer, interval).map((amountCents) => ({
      lookupKey: stripeLookupKey(offer, interval, amountCents),
      interval,
      amountCents,
    })),
  );
}

/** Athletes a free account may coach on an instance with billing. */
export const FREE_PLAN_MAX_ATHLETES = OFFERS[Offer.FREE]
  .maxCoachedAthletes as number;

/**
 * App Store auto-renewable subscriptions of the "Supporter" group in App
 * Store Connect, one per tier and interval. Apple charges its own nearest
 * price point; amountCents is the tier it stands for. The first two were
 * sold before the tiers and stand for the lowest one.
 */
export interface AppleSupporterProduct {
  productId: string;
  /** The App Store sells subscriptions only */
  interval: RecurringInterval;
  amountCents: number;
}

export const APPLE_SUPPORTER_PRODUCTS: readonly AppleSupporterProduct[] = [
  {
    productId: 'org.openathlete.supporter.monthly',
    interval: BillingInterval.MONTH,
    amountCents: 500,
  },
  {
    productId: 'org.openathlete.supporter.monthly.800',
    interval: BillingInterval.MONTH,
    amountCents: 800,
  },
  {
    productId: 'org.openathlete.supporter.monthly.1200',
    interval: BillingInterval.MONTH,
    amountCents: 1200,
  },
  {
    productId: 'org.openathlete.supporter.yearly',
    interval: BillingInterval.YEAR,
    amountCents: 5000,
  },
  {
    productId: 'org.openathlete.supporter.yearly.8000',
    interval: BillingInterval.YEAR,
    amountCents: 8000,
  },
  {
    productId: 'org.openathlete.supporter.yearly.12000',
    interval: BillingInterval.YEAR,
    amountCents: 12000,
  },
];

/** The tier and interval of an App Store product; null when it is not ours. */
export function appleSupporterProduct(
  productId: string,
): AppleSupporterProduct | null {
  return (
    APPLE_SUPPORTER_PRODUCTS.find((item) => item.productId === productId) ??
    null
  );
}

/** The App Store product of a tier, if one is sold for it. */
export function appleProductFor(
  interval: BillingInterval,
  amountCents: number,
): AppleSupporterProduct | null {
  return (
    APPLE_SUPPORTER_PRODUCTS.find(
      (item) => item.interval === interval && item.amountCents === amountCents,
    ) ?? null
  );
}

/**
 * Google Play sells Supporter as one subscription with a base plan per tier
 * and interval: a change of tier is then a change of plan within the same
 * subscription, which Google Play handles by itself. Google charges the
 * price set on the base plan; amountCents is the tier it stands for.
 */
export const GOOGLE_SUPPORTER_SUBSCRIPTION_ID = 'supporter';

export interface GoogleSupporterProduct {
  /** Base plan of the subscription, in the Play Console */
  basePlanId: string;
  /** Google Play sells subscriptions only here */
  interval: RecurringInterval;
  amountCents: number;
}

export const GOOGLE_SUPPORTER_PRODUCTS: readonly GoogleSupporterProduct[] =
  RECURRING_INTERVALS.flatMap((interval) =>
    tierPrices(Offer.SUPPORTER, interval).map((amountCents) => ({
      basePlanId: `${interval}-${amountCents}`,
      interval,
      amountCents,
    })),
  );

/**
 * The tier and interval of a Google Play base plan; null when the product
 * or the plan is not ours.
 */
export function googleSupporterProduct(
  productId: string,
  basePlanId: string,
): GoogleSupporterProduct | null {
  if (productId !== GOOGLE_SUPPORTER_SUBSCRIPTION_ID) return null;
  return (
    GOOGLE_SUPPORTER_PRODUCTS.find((item) => item.basePlanId === basePlanId) ??
    null
  );
}

/** The Google Play base plan of a tier, if one is sold for it. */
export function googleProductFor(
  interval: BillingInterval,
  amountCents: number,
): GoogleSupporterProduct | null {
  return (
    GOOGLE_SUPPORTER_PRODUCTS.find(
      (item) => item.interval === interval && item.amountCents === amountCents,
    ) ?? null
  );
}

/** Error code of a coach who may not take one more athlete */
export const ATHLETE_LIMIT_REACHED_ERROR = 'ATHLETE_LIMIT_REACHED';

/** Error code of starting a Coach trial that was already used */
export const COACH_TRIAL_USED_ERROR = 'COACH_TRIAL_USED';

/** What a club runs on: free up to its limits, the Club plan, or Organisation */
export type ClubPlan = 'free' | 'club' | 'organisation';

/** Whom a club's limits count: its athlete members, or its staff */
export type ClubMemberKind = 'athlete' | 'staff';

/**
 * The members a club may have on its plan; null: no limit. Organisation
 * takes the athletes of its tier (null: agreed by hand, without a limit).
 */
export function clubLimits(
  plan: ClubPlan,
  organisationAthletes: number | null = null,
): Record<ClubMemberKind, number | null> {
  if (plan === 'organisation') {
    return { athlete: organisationAthletes, staff: null };
  }
  const offer = OFFERS[plan === 'club' ? Offer.CLUB : Offer.FREE];
  return { athlete: offer.maxClubAthletes, staff: offer.maxClubStaff };
}

/**
 * Whether a club may take one more member of a kind. A club over its
 * limits keeps everyone: only a new member is refused.
 */
export function clubHasRoom(
  plan: ClubPlan,
  kind: ClubMemberKind,
  count: number,
  organisationAthletes: number | null = null,
): boolean {
  const limit = clubLimits(plan, organisationAthletes)[kind];
  return limit === null || count < limit;
}

/** Error code of a club that may not take one more member of a kind */
export const CLUB_MEMBER_LIMIT_ERROR = 'CLUB_MEMBER_LIMIT_REACHED';

/** The Club plan is paid once a year, by the club: its price, in cents */
export const CLUB_PLAN_PRICE_CENTS = tierPrices(
  Offer.CLUB,
  BillingInterval.YEAR,
)[0];

/** Error code of a checkout for a club whose Club plan already runs */
export const CLUB_PLAN_ACTIVE_ERROR = 'CLUB_PLAN_ACTIVE';

/**
 * How an Organisation is billed. Every way commits for a year:
 * - `monthly`: committed for 12 months, paid each month;
 * - `yearly`: the 12 months paid at once;
 * - `flexible`: paid each month without commitment, 20 % more.
 */
export const ORGANISATION_BILLINGS = ['monthly', 'yearly', 'flexible'] as const;
export type OrganisationBilling = (typeof ORGANISATION_BILLINGS)[number];

/** Organisation is sold in euros, and in dollars for North America */
export const ORGANISATION_CURRENCIES = ['eur', 'usd'] as const;
export type OrganisationCurrency = (typeof ORGANISATION_CURRENCIES)[number];

/** Months an Organisation on `monthly` commits to, renewed by year */
export const ORGANISATION_COMMITMENT_MONTHS = 12;

/** What going without the commitment adds to the monthly price */
export const ORGANISATION_FLEXIBLE_MARKUP = 1.2;

/**
 * Dollars per euro for the Organisation prices, rounded to the nearest
 * 5 $ so that they read as prices, not as a conversion.
 */
const ORGANISATION_USD_PER_EUR = 1.15;
const nearest5Dollars = (cents: number) => Math.round(cents / 500) * 500;

export interface OrganisationTier {
  /** Athlete members the club may have on this tier */
  maxAthletes: number;
  /** Cents, before VAT, of each billing: a month, or the year at once */
  prices: Record<OrganisationCurrency, Record<OrganisationBilling, number>>;
}

function organisationTier(
  maxAthletes: number,
  monthlyEurCents: number,
): OrganisationTier {
  const monthlyUsd = nearest5Dollars(
    monthlyEurCents * ORGANISATION_USD_PER_EUR,
  );
  return {
    maxAthletes,
    prices: {
      eur: {
        monthly: monthlyEurCents,
        yearly: monthlyEurCents * 12,
        flexible: Math.round(monthlyEurCents * ORGANISATION_FLEXIBLE_MARKUP),
      },
      usd: {
        monthly: monthlyUsd,
        yearly: monthlyUsd * 12,
        flexible: nearest5Dollars(monthlyUsd * ORGANISATION_FLEXIBLE_MARKUP),
      },
    },
  };
}

/**
 * The Organisation tiers, by the number of athlete members, never per
 * athlete: coaches are unlimited and athletes pay nothing. Beyond the last
 * tier, on quote. Prices exclude VAT (businesses): Stripe Tax adds it, or
 * reverse-charges it to an EU business with a VAT number.
 */
export const ORGANISATION_TIERS: readonly OrganisationTier[] = [
  organisationTier(150, 15000),
  organisationTier(300, 29000),
  organisationTier(600, 52500),
  organisationTier(1000, 82500),
];

/** Cents before VAT of a price quoted by hand, in each currency */
export type OrganisationPrice = Record<OrganisationCurrency, number>;

const organisationPrice = (eurCents: number): OrganisationPrice => ({
  eur: eurCents,
  usd: nearest5Dollars(eurCents * ORGANISATION_USD_PER_EUR),
});

/**
 * What an Organisation may add to its tier. Quoted and invoiced by hand
 * after the call: no Stripe price reads them, the site and the terms of
 * sale do.
 * - `brandSetup`: its own name, colours and domain put in place, once;
 * - `brandMonthly`: kept working with every release, each month;
 * - `customWorkFrom`: where a link to its billing or a specific
 *   development starts, on quote.
 */
export const ORGANISATION_EXTRAS = {
  brandSetup: organisationPrice(49000),
  brandMonthly: organisationPrice(9000),
  customWorkFrom: organisationPrice(150000),
} as const;

/** From this tier, the brand is part of the tier: no setup, nothing a month */
export const ORGANISATION_BRAND_INCLUDED_FROM = 600;

/** The free pilot before the yearly commitment, opened by hand */
export const ORGANISATION_PILOT = { days: 30, coaches: 2 } as const;

/**
 * What a tier costs with its options, in cents before VAT: each month, the
 * first year (with the brand's setup) and the years after.
 */
export function organisationCosts(
  tier: OrganisationTier,
  options: {
    billing: OrganisationBilling;
    currency: OrganisationCurrency;
    brand: boolean;
  },
): {
  tierMonthly: number;
  brandMonthly: number;
  brandSetup: number;
  firstYear: number;
  nextYears: number;
} {
  const { billing, currency, brand } = options;
  const prices = tier.prices[currency];
  const tierMonthly = billing === 'flexible' ? prices.flexible : prices.monthly;
  // From ORGANISATION_BRAND_INCLUDED_FROM the brand is part of the tier
  const paidBrand =
    brand && tier.maxAthletes < ORGANISATION_BRAND_INCLUDED_FROM;
  const brandMonthly = paidBrand
    ? ORGANISATION_EXTRAS.brandMonthly[currency]
    : 0;
  const brandSetup = paidBrand ? ORGANISATION_EXTRAS.brandSetup[currency] : 0;
  const nextYears = (tierMonthly + brandMonthly) * 12;
  return {
    tierMonthly,
    brandMonthly,
    brandSetup,
    firstYear: nextYears + brandSetup,
    nextYears,
  };
}

/** The smallest tier that takes `athletes`; null beyond the last: on quote */
export function organisationTierFor(athletes: number): OrganisationTier | null {
  return (
    ORGANISATION_TIERS.find((tier) => athletes <= tier.maxAthletes) ?? null
  );
}

/** The tier above one, to propose when a club is full; null: on quote */
export function nextOrganisationTier(
  maxAthletes: number | null,
): OrganisationTier | null {
  if (maxAthletes === null) return null;
  return (
    ORGANISATION_TIERS.find((tier) => tier.maxAthletes > maxAthletes) ?? null
  );
}

/**
 * Lookup key of an Organisation price. One Stripe price per tier and
 * billing, in euros with a dollar amount in its currency_options.
 */
export function organisationLookupKey(
  maxAthletes: number,
  billing: OrganisationBilling,
): string {
  return `organisation_${maxAthletes}_${billing}`;
}

/** The tier and billing of an Organisation lookup key; null for another */
export function organisationPriceOf(
  lookupKey: string | null | undefined,
): { tier: OrganisationTier; billing: OrganisationBilling } | null {
  const match = /^organisation_(\d+)_(monthly|yearly|flexible)$/.exec(
    lookupKey ?? '',
  );
  if (!match) return null;
  const tier = ORGANISATION_TIERS.find(
    (item) => item.maxAthletes === Number(match[1]),
  );
  return tier ? { tier, billing: match[2] as OrganisationBilling } : null;
}

/** Every Organisation price of the Stripe catalogue, by its euro amount */
export function organisationStripePrices(): StripePriceSpec[] {
  return ORGANISATION_TIERS.flatMap((tier) =>
    ORGANISATION_BILLINGS.map((billing) => ({
      lookupKey: organisationLookupKey(tier.maxAthletes, billing),
      interval:
        billing === 'yearly' ? BillingInterval.YEAR : BillingInterval.MONTH,
      amountCents: tier.prices.eur[billing],
    })),
  );
}

/** Error code of a checkout for a club whose Organisation already runs */
export const ORGANISATION_ACTIVE_ERROR = 'ORGANISATION_ACTIVE';
