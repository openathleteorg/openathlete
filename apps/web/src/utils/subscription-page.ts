import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { coachPlanOf } from '@/utils/coach-plans';
import { supporterPriceLabel } from '@/utils/supporter';

import { BillingInterval, CurrentSubscriptionDto } from '@openathlete/shared';

/**
 * Whoever coaches athletes, or pays for a plan to: not the space, which
 * says where the user is in the app, not what they do.
 */
export function coachesSomeone(
  subscription:
    Pick<CurrentSubscriptionDto, 'coaching' | 'plan' | 'entitled'> | undefined,
): boolean {
  return (
    (subscription?.coaching?.athletes ?? 0) > 0 ||
    coachPlanOf(subscription) !== null
  );
}

/**
 * What the subscription page offers on the free plan, in order. Someone who
 * coaches sees the plans made for them first; a coach without athletes yet
 * after Supporter; an athlete Supporter only. During the Coach trial, which
 * gives the Supporter perks already, only the Coach plans.
 */
export function freePlanSections(
  subscription: Pick<CurrentSubscriptionDto, 'coaching' | 'plan' | 'entitled'>,
  coachSpace: boolean,
): ('coach' | 'supporter')[] {
  if (subscription.coaching?.trial.status === 'running') return ['coach'];
  if (coachesSomeone(subscription)) return ['coach', 'supporter'];
  return coachSpace ? ['supporter', 'coach'] : ['supporter'];
}

/** A day, as the app's language writes it */
export function shortDate(date: Date | string): string {
  return new Date(date).toLocaleDateString(getLocale(), {
    dateStyle: 'medium',
  });
}

/** An amount in units of a currency, as the app's language writes it */
export function money(amount: number, currency: string): string {
  return new Intl.NumberFormat(getLocale(), {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount);
}

/**
 * The price of the plan, and what a promotion code brings it down to while
 * it runs: "€60 the first year, then €120/year"
 */
export function priceWithDiscount(
  subscription: Pick<
    CurrentSubscriptionDto,
    'amountCents' | 'discount' | 'currentPeriodEnd'
  >,
  interval: BillingInterval,
): string {
  const full = supporterPriceLabel(interval, subscription.amountCents ?? 0);
  const discount = subscription.discount;
  if (!discount) return full;
  const discounted =
    interval === BillingInterval.YEAR
      ? money(discount.amountCents / 100, 'eur')
      : supporterPriceLabel(interval, discount.amountCents);
  if (!discount.endsAt) return discounted;
  const endsAt = new Date(discount.endsAt);
  // A yearly code that ends with the first year paid
  const firstYear =
    interval === BillingInterval.YEAR &&
    subscription.currentPeriodEnd !== null &&
    Math.abs(
      endsAt.getTime() - new Date(subscription.currentPeriodEnd).getTime(),
    ) <
      3 * 24 * 60 * 60 * 1000;
  return firstYear
    ? m.subscription_discount_first_year({ discounted, price: full })
    : m.subscription_discount_until({
        discounted,
        date: endsAt.toLocaleDateString(getLocale(), { dateStyle: 'long' }),
        price: full,
      });
}
