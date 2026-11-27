import {
  SUPPORTER_MONTHLY_EUR,
  SUPPORTER_MONTHLY_TIERS_EUR,
  SUPPORTER_YEARLY_EUR,
  SUPPORTER_YEARLY_TIERS_EUR,
} from '@/config';
import { formatPrice } from '@/content/pricing';
import { DATE_LOCALES, type SupportedLocale } from '@/utils/locales';

import {
  BillingInterval,
  COACH_TRIAL_DAYS,
  FREE_PLAN_MAX_ATHLETES,
  OFFERS,
  ONCE_PAYMENT_MONTHS,
  Offer,
  tierPrices,
} from '@openathlete/shared';

/** The one-time Supporter payment, in euros, and the months it gives */
const SUPPORTER_ONCE_EUR =
  (tierPrices(Offer.SUPPORTER, BillingInterval.ONCE)[0] ?? 0) / 100;

/**
 * Supporter prices formatted for a locale, as message inputs: messages never
 * hold a price, so that the offers table stays the only source.
 * - `month`, `year`: the lowest tier ("from" phrasing, coach price);
 * - `monthTiers`, `yearTiers`: every tier, as "5 €, 8 € or 12 €";
 * - `once`, `months`: the one-time payment and the months it gives;
 * - `coachMonth`... `proYear`: the Coach and Coach Pro prices;
 * - `free`, `coach`, `days`, `clubAthletes`, `clubStaff`: the limits of
 *   coaching, the Coach trial and free clubs.
 */
export function supporterPriceVars(locale: SupportedLocale) {
  const intl = DATE_LOCALES[locale];
  const price = (amount: number) => formatPrice(amount, 'EUR', intl);
  const planPrice = (offer: Offer, interval: BillingInterval) =>
    price((tierPrices(offer, interval)[0] ?? 0) / 100);
  const tiers = (amounts: readonly number[]) =>
    new Intl.ListFormat(intl, { type: 'disjunction' }).format(
      amounts.map(price),
    );
  return {
    month: price(SUPPORTER_MONTHLY_EUR),
    year: price(SUPPORTER_YEARLY_EUR),
    monthTiers: tiers(SUPPORTER_MONTHLY_TIERS_EUR),
    yearTiers: tiers(SUPPORTER_YEARLY_TIERS_EUR),
    once: price(SUPPORTER_ONCE_EUR),
    months: String(ONCE_PAYMENT_MONTHS),
    coachMonth: planPrice(Offer.COACH, BillingInterval.MONTH),
    coachYear: planPrice(Offer.COACH, BillingInterval.YEAR),
    proMonth: planPrice(Offer.COACH_PRO, BillingInterval.MONTH),
    proYear: planPrice(Offer.COACH_PRO, BillingInterval.YEAR),
    free: String(FREE_PLAN_MAX_ATHLETES),
    coach: String(OFFERS[Offer.COACH].maxCoachedAthletes),
    days: String(COACH_TRIAL_DAYS),
    clubAthletes: String(OFFERS[Offer.FREE].maxClubAthletes),
    clubStaff: String(OFFERS[Offer.FREE].maxClubStaff),
  };
}

/**
 * The Supporter plan as schema.org offers: one per tier and billing period,
 * since tiers differ only in price.
 */
export function supporterOffers(url?: string): Record<string, unknown>[] {
  const offer = (price: number, duration: 'P1M' | 'P1Y') => ({
    '@type': 'Offer',
    name: `Supporter (${duration === 'P1M' ? 'monthly' : 'yearly'}, ${price} EUR)`,
    ...(url ? { url } : {}),
    price: String(price),
    priceCurrency: 'EUR',
    availability: 'https://schema.org/InStock',
    priceSpecification: {
      '@type': 'UnitPriceSpecification',
      price,
      priceCurrency: 'EUR',
      valueAddedTaxIncluded: true,
      billingDuration: duration,
    },
  });
  return [
    ...SUPPORTER_MONTHLY_TIERS_EUR.map((price) => offer(price, 'P1M')),
    ...SUPPORTER_YEARLY_TIERS_EUR.map((price) => offer(price, 'P1Y')),
  ];
}
