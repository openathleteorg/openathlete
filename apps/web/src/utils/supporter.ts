import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';

import {
  BillingInterval,
  CurrentSubscriptionDto,
  Offer,
  SubscriptionPlan,
  SubscriptionStatus,
  isPaidPlan,
  tierPrices,
} from '@openathlete/shared';

/** The Supporter tiers of an interval, in cents, lowest first. */
export function supporterTiers(interval: BillingInterval): readonly number[] {
  return tierPrices(Offer.SUPPORTER, interval);
}

/**
 * The Supporter tier of an interval the offer shows, in cents: the lowest.
 * A higher one is a choice the user asks to see.
 */
export function defaultSupporterTier(interval: BillingInterval): number {
  return supporterTiers(interval)[0]!;
}

/** The same tier position in the other interval (8 €/month ↔ 80 €/year) */
export function sameTierIn(
  amountCents: number,
  from: BillingInterval,
  to: BillingInterval,
): number {
  const index = supporterTiers(from).indexOf(amountCents);
  return supporterTiers(to)[index] ?? defaultSupporterTier(to);
}

/** Euros from cents, without decimals when there are none: 8, 7.99 (7,99) */
function euros(amountCents: number): string {
  const whole = Number.isInteger(amountCents / 100);
  return new Intl.NumberFormat(getLocale(), {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amountCents / 100);
}

/**
 * What a yearly price comes to each month, next to what is billed:
 * "€4.17/month, billed €50/year". Web prices only: a store names its own.
 */
export function supporterYearlyPerMonthLabel(amountCents: number): {
  perMonth: string;
  billed: string;
} {
  return {
    perMonth: m.supporter_price_month({
      price: euros(Math.round(amountCents / 12)),
    }),
    billed: supporterPriceLabel(BillingInterval.YEAR, amountCents),
  };
}

/** A Supporter price, e.g. "€8/month", "80 €/an" or "50 € une fois". */
export function supporterPriceLabel(
  interval: BillingInterval,
  amountCents: number,
): string {
  const price = euros(amountCents);
  switch (interval) {
    case BillingInterval.YEAR:
      return m.supporter_price_year({ price });
    case BillingInterval.ONCE:
      return m.supporter_price_once({ price });
    default:
      return m.supporter_price_month({ price });
  }
}

/**
 * A page of the website, in the language of the app (the website serves
 * English without a prefix). Only the hosted instance sells subscriptions,
 * so the website defaults to openathlete.org.
 */
export function websiteUrl(path: string): string {
  const website = (
    (import.meta.env.VITE_WEBSITE_URL as string | undefined) ||
    'https://openathlete.org'
  ).replace(/\/$/, '');
  const locale = getLocale();
  const prefix = locale === 'en' ? '' : `/${locale.toLowerCase()}`;
  return `${website}${prefix}${path}`;
}

/** The terms of sale on the website */
export function termsOfSaleUrl(): string {
  return websiteUrl('/terms-of-sale');
}

/** The name of a way to pay: yearly, monthly, once */
export function supporterIntervalName(interval: BillingInterval): string {
  switch (interval) {
    case BillingInterval.YEAR:
      return m.supporter_interval_yearly();
    case BillingInterval.ONCE:
      return m.supporter_interval_once();
    default:
      return m.supporter_interval_monthly();
  }
}

/** On a paid plan (Supporter, Coach, Coach Pro), or one that has not run out yet */
export function isActiveSupporter(
  subscription: Pick<CurrentSubscriptionDto, 'plan' | 'status'>,
): boolean {
  return (
    isPaidPlan(subscription.plan) &&
    subscription.status !== SubscriptionStatus.CANCELED
  );
}

/**
 * Whether the user has the Supporter perks now, whatever gives them: there
 * is nothing to ask of them. An API that does not say yet (the web app is
 * deployed before it) is read from the plan.
 */
export function hasSupporterPerks(
  subscription: Pick<CurrentSubscriptionDto, 'plan' | 'status'> &
    Partial<Pick<CurrentSubscriptionDto, 'supporterPerks'>>,
): boolean {
  return subscription.supporterPerks ?? isPaidPlan(currentPlanOf(subscription));
}

/**
 * The plan whose rights the user has now: a Supporter subscription that is
 * cancelled, unpaid or incomplete gives the free plan's, as the API decides
 */
export function currentPlanOf(
  subscription: Pick<CurrentSubscriptionDto, 'plan' | 'status'>,
): SubscriptionPlan {
  const entitled =
    subscription.status === SubscriptionStatus.ACTIVE ||
    subscription.status === SubscriptionStatus.TRIALING;
  return entitled ? subscription.plan : SubscriptionPlan.FREE;
}
