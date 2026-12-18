import {
  BillingInterval,
  COACH_TRIAL_DAYS,
  FREE_PLAN_MAX_ATHLETES,
  OFFERS,
  ONCE_PAYMENT_MONTHS,
  Offer,
  PROJECT_LINKS,
  SOCIAL_ACCOUNTS,
  tierPrices,
} from '@openathlete/shared';

export const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'https://app.openathlete.org';
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://openathlete.org';
export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export const BUY_ME_A_COFFEE_URL = PROJECT_LINKS.buyMeACoffee;
export const GITHUB_URL = PROJECT_LINKS.github;
export const APP_STORE_URL = 'https://apps.apple.com/app/id6756783342';
export const GOOGLE_PLAY_URL =
  'https://play.google.com/store/apps/details?id=org.openathlete';
/**
 * `pt` of Apple's campaign links: the provider ID of the developer account,
 * shown by App Store Connect > Analytics > Acquisition > Campaigns >
 * Generate campaign link. While empty, App Store links carry no campaign.
 */
export const APP_STORE_PROVIDER_TOKEN = '128387910';
export const DISCORD_URL = PROJECT_LINKS.discord;
/** The project's accounts, from libs/shared: the footer, sameAs, llms.txt */
export const SOCIAL_LINKS = SOCIAL_ACCOUNTS;
export const DOCS_URL = 'https://docs.openathlete.org';
export const SELF_HOSTING_DOCS_URL = `${DOCS_URL}/docs/getting-started/self-hosting`;
export const MCP_URL = 'https://api.openathlete.org/mcp';
/** The connector's page in Glama's MCP directory; lists that index it ask for a link from this site. */
export const GLAMA_CONNECTOR_URL =
  'https://glama.ai/mcp/connectors/org.openathlete/mcp';
export const CONTACT_EMAIL = 'contact@openathlete.org';

/**
 * Where a structure books its 20-minute call (the openathlete-meet service).
 * Empty, the button writes to CONTACT_EMAIL instead.
 */
export const ORGANISATION_CALL_URL = 'https://meet.openathlete.org';
/** Founding organisations: places, months of frozen price, last day */
export const FOUNDING_ORGANISATIONS = {
  places: 5,
  frozenMonths: 24,
  tierDiscountPercent: 25,
  closesOn: '2027-06-30',
} as const;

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
 * number. Sold on the web; a first plan charges nothing for its first days.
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
 * Clubs: free up to these members, then the Club plan, by the year, for the
 * whole club.
 */
export const CLUB_FREE_ATHLETES = OFFERS[Offer.FREE].maxClubAthletes as number;
export const CLUB_FREE_STAFF = OFFERS[Offer.FREE].maxClubStaff as number;
export const CLUB_ATHLETES = OFFERS[Offer.CLUB].maxClubAthletes as number;
export const CLUB_YEARLY_EUR = euros(
  tierPrices(Offer.CLUB, BillingInterval.YEAR),
)[0];
