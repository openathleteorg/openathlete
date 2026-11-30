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
 */
export enum Offer {
  FREE = 'FREE',
  SUPPORTER = 'SUPPORTER',
  COACH = 'COACH',
  COACH_PRO = 'COACH_PRO',
  CLUB = 'CLUB',
  CLUB_PLUS = 'CLUB_PLUS',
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

/** What a club runs on: free up to its limits, or the Club plan */
export type ClubPlan = 'free' | 'club';

/** Whom a club's limits count: its athlete members, or its staff */
export type ClubMemberKind = 'athlete' | 'staff';

/** The members a club may have on its plan; null: no limit */
export function clubLimits(
  plan: ClubPlan,
): Record<ClubMemberKind, number | null> {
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
): boolean {
  const limit = clubLimits(plan)[kind];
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
