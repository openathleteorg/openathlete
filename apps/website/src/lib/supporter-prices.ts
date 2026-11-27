import {
  CLUB_ATHLETES,
  CLUB_FREE_ATHLETES,
  CLUB_FREE_STAFF,
  CLUB_YEARLY_EUR,
  COACH_ATHLETES,
  COACH_MONTHLY_EUR,
  COACH_PRO_MONTHLY_EUR,
  COACH_PRO_YEARLY_EUR,
  COACH_TRIAL_LENGTH_DAYS,
  COACH_YEARLY_EUR,
  FREE_COACHED_ATHLETES,
  MIGRATION_CODE,
  MIGRATION_DISCOUNT,
  SUPPORTER_MONTHLY_EUR,
  SUPPORTER_MONTHLY_TIERS_EUR,
  SUPPORTER_ONCE_EUR,
  SUPPORTER_ONCE_MONTHS,
  SUPPORTER_YEARLY_EUR,
  SUPPORTER_YEARLY_TIERS_EUR,
} from '@/config';
import { formatPrice } from '@/content/pricing';
import { DATE_LOCALES, type SupportedLocale } from '@/utils/locales';

/**
 * Prices and limits formatted for a locale, as message inputs: messages
 * never hold a price or a limit, so that the offers table stays the only
 * source.
 * - `month`, `year`: the lowest Supporter tier ("from" phrasing);
 * - `monthTiers`, `yearTiers`: every tier, as "5 €, 8 € or 12 €";
 * - `once`, `months`: the one-time payment and the months it gives;
 * - `coachMonth`, `coachYear`, `coachProMonth`, `coachProYear`: the coach
 *   plans; `coachMonthEquivalent`: the yearly Coach price over twelve
 *   months; `coachYearMigration`, `coachProYearMigration`: the first year
 *   with the migration code;
 * - `clubYear`: the Club plan;
 * - `free`, `coach`: athletes coached for free and with Coach; `days`: the
 *   Coach trial; `clubAthletes`, `clubStaff`, `clubMax`: members of a free
 *   club and of a club on the Club plan; `code`: the migration code.
 */
export function supporterPriceVars(locale: SupportedLocale) {
  const intl = DATE_LOCALES[locale];
  const price = (amount: number) => formatPrice(amount, 'EUR', intl);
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
    months: String(SUPPORTER_ONCE_MONTHS),
    coachMonth: price(COACH_MONTHLY_EUR),
    coachYear: price(COACH_YEARLY_EUR),
    coachMonthEquivalent: price(COACH_YEARLY_EUR / 12),
    coachYearMigration: price(COACH_YEARLY_EUR * (1 - MIGRATION_DISCOUNT)),
    coachProMonth: price(COACH_PRO_MONTHLY_EUR),
    coachProYear: price(COACH_PRO_YEARLY_EUR),
    coachProYearMigration: price(
      COACH_PRO_YEARLY_EUR * (1 - MIGRATION_DISCOUNT),
    ),
    clubYear: price(CLUB_YEARLY_EUR),
    free: String(FREE_COACHED_ATHLETES),
    coach: String(COACH_ATHLETES),
    days: String(COACH_TRIAL_LENGTH_DAYS),
    clubAthletes: String(CLUB_FREE_ATHLETES),
    clubStaff: String(CLUB_FREE_STAFF),
    clubMax: String(CLUB_ATHLETES),
    code: MIGRATION_CODE,
  };
}

/** One schema.org offer of a plan, VAT included */
function planOffer(
  name: string,
  price: number,
  duration: 'P1M' | 'P1Y',
  url?: string,
): Record<string, unknown> {
  return {
    '@type': 'Offer',
    name: `${name} (${duration === 'P1M' ? 'monthly' : 'yearly'}, ${price} EUR)`,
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
  };
}

/**
 * The coach plans as schema.org offers: one per price really sold. The Club
 * plan joins them when it can be paid online.
 */
export function coachOffers(url?: string): Record<string, unknown>[] {
  return [
    planOffer('Coach', COACH_MONTHLY_EUR, 'P1M', url),
    planOffer('Coach', COACH_YEARLY_EUR, 'P1Y', url),
    planOffer('Coach Pro', COACH_PRO_MONTHLY_EUR, 'P1M', url),
    planOffer('Coach Pro', COACH_PRO_YEARLY_EUR, 'P1Y', url),
  ];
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
