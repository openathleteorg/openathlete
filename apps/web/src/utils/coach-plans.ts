import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { isAxiosError } from 'axios';

import {
  ATHLETE_LIMIT_REACHED_ERROR,
  BillingInterval,
  CLUB_MEMBER_LIMIT_ERROR,
  CurrentSubscriptionDto,
  OFFERS,
  Offer,
  SubscriptionPlan,
  featuredPrice,
} from '@openathlete/shared';

import { supporterPriceLabel } from './supporter';

/** The plans a coach buys, the smaller first */
export const COACH_OFFERS = [Offer.COACH, Offer.COACH_PRO] as const;
export type CoachOfferKey = (typeof COACH_OFFERS)[number];

/** Where coaches who leave another platform ask for help to move */
export const CONTACT_EMAIL = 'contact@openathlete.org';

/** Athletes the Coach plan covers */
export const COACH_PLAN_ATHLETES = OFFERS[Offer.COACH]
  .maxCoachedAthletes as number;

export function coachPlanName(offer: CoachOfferKey): string {
  return offer === Offer.COACH ? m.plan_coach_name() : m.plan_coach_pro_name();
}

/** The price of a coach plan for an interval, in cents */
export function coachPlanCents(
  offer: CoachOfferKey,
  interval: BillingInterval,
): number {
  return featuredPrice(offer, interval) ?? 0;
}

/** "12 € per month": the price of a coach plan, as the offers table has it */
export function coachPlanPriceLabel(
  offer: CoachOfferKey,
  interval: BillingInterval,
): string {
  return supporterPriceLabel(interval, coachPlanCents(offer, interval));
}

/** The coach plan the user pays for now, if any */
export function coachPlanOf(
  subscription: Pick<CurrentSubscriptionDto, 'plan' | 'entitled'> | undefined,
): CoachOfferKey | null {
  if (!subscription?.entitled) return null;
  if (subscription.plan === SubscriptionPlan.COACH) return Offer.COACH;
  if (subscription.plan === SubscriptionPlan.COACH_PRO) return Offer.COACH_PRO;
  return null;
}

function errorCode(error: unknown): { code?: unknown; limit?: unknown } | null {
  if (!isAxiosError(error) || !error.response) return null;
  return (error.response.data ?? null) as { code?: unknown; limit?: unknown };
}

/**
 * The limit an API refusal names when a coach may not take one more
 * athlete (ATHLETE_LIMIT_REACHED); null for any other error.
 */
export function athleteLimitOf(error: unknown): number | null {
  const data = errorCode(error);
  if (data?.code !== ATHLETE_LIMIT_REACHED_ERROR) return null;
  return typeof data.limit === 'number' ? data.limit : 0;
}

/** Whether an API refusal says the club has no room for one more member */
export function isClubMemberLimit(error: unknown): boolean {
  return errorCode(error)?.code === CLUB_MEMBER_LIMIT_ERROR;
}

/** Where the plans are: the subscription settings, with where one came from */
export function coachPlansPath(source: string): string {
  return `${getPath(['dashboard', 'settings'])}?tab=subscription&source=${source}`;
}
