import {
  BillingInterval,
  COACH_TRIAL_DAYS,
  FREE_PLAN_MAX_ATHLETES,
  OFFERS,
  ONCE_PAYMENT_MONTHS,
  Offer,
  tierPrices,
} from '@openathlete/shared';

export const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'https://app.openathlete.org';
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://openathlete.org';
export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export const BUY_ME_A_COFFEE_URL = 'https://buymeacoffee.com/openathlete';
export const GITHUB_URL = 'https://github.com/openathleteorg/openathlete';
export const APP_STORE_URL = 'https://apps.apple.com/app/id6756783342';
export const GOOGLE_PLAY_URL =
  'https://play.google.com/store/apps/details?id=org.openathlete';
export const DISCORD_URL = 'https://discord.gg/j4PP6tDwuP';
export const DOCS_URL = 'https://docs.openathlete.org';
export const SELF_HOSTING_DOCS_URL = `${DOCS_URL}/docs/getting-started/self-hosting`;
export const MCP_URL = 'https://api.openathlete.org/mcp';
export const CONTACT_EMAIL = 'contact@openathlete.org';

const euros = (cents: readonly number[]) => cents.map((amount) => amount / 100);

/**
 * Supporter tiers of the hosted instance, in euros, VAT included, read from
 * the offers table of libs/shared. Tiers have the same content: a higher one
 * is a bigger contribution.
 */
export const SUPPORTER_MONTHLY_TIERS_EUR = euros(
  tierPrices(Offer.SUPPORTER, BillingInterval.MONTH),
);
export const SUPPORTER_YEARLY_TIERS_EUR = euros(
  tierPrices(Offer.SUPPORTER, BillingInterval.YEAR),
);

/**
 * The lowest tier: the "from" price, and what a coach pays to lift the
 * athlete limit, which every tier does.
 */
export const SUPPORTER_MONTHLY_EUR = SUPPORTER_MONTHLY_TIERS_EUR[0];
export const SUPPORTER_YEARLY_EUR = SUPPORTER_YEARLY_TIERS_EUR[0];

/**
 * Supporter paid once, on the web only: the price of a year, for the months
 * it gives, with no subscription.
 */
export const SUPPORTER_ONCE_EUR = euros(
  tierPrices(Offer.SUPPORTER, BillingInterval.ONCE),
)[0];
export const SUPPORTER_ONCE_MONTHS = ONCE_PAYMENT_MONTHS;

/**
 * Coaching: free up to FREE_COACHED_ATHLETES athletes, then a fixed price,
 * never per athlete. Coach covers COACH_ATHLETES athletes, Coach Pro any
 * number. Sold on the web, after a trial that needs no card.
 */
export const FREE_COACHED_ATHLETES = FREE_PLAN_MAX_ATHLETES;
export const COACH_ATHLETES = OFFERS[Offer.COACH].maxCoachedAthletes as number;
export const COACH_MONTHLY_EUR = euros(
  tierPrices(Offer.COACH, BillingInterval.MONTH),
)[0];
export const COACH_YEARLY_EUR = euros(
  tierPrices(Offer.COACH, BillingInterval.YEAR),
)[0];
export const COACH_PRO_MONTHLY_EUR = euros(
  tierPrices(Offer.COACH_PRO, BillingInterval.MONTH),
)[0];
export const COACH_PRO_YEARLY_EUR = euros(
  tierPrices(Offer.COACH_PRO, BillingInterval.YEAR),
)[0];
export const COACH_TRIAL_LENGTH_DAYS = COACH_TRIAL_DAYS;

/**
 * The promotion code for coaches who come from another platform, entered on
 * the payment page: this share off, for the first year.
 */
export const MIGRATION_CODE = 'MIGRATION';
export const MIGRATION_DISCOUNT = 0.5;

/**
 * Clubs: free up to these members, then the Club plan, by the year, for the
 * whole club.
 */
export const CLUB_FREE_ATHLETES = OFFERS[Offer.FREE].maxClubAthletes as number;
export const CLUB_FREE_STAFF = OFFERS[Offer.FREE].maxClubStaff as number;
export const CLUB_ATHLETES = OFFERS[Offer.CLUB].maxClubAthletes as number;
export const CLUB_YEARLY_EUR = euros(
  tierPrices(Offer.CLUB, BillingInterval.YEAR),
)[0];
