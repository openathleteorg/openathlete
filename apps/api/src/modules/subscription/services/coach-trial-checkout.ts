import { COACH_TRIAL_DAYS, Offer, WebOffer } from '@openathlete/shared';

const HOUR = 60 * 60 * 1000;

/**
 * Stripe takes a trial end at least 48 hours away; a few minutes more
 * cover the time between this answer and the session Stripe creates.
 */
export const MIN_TRIAL_LEFT = 48 * HOUR + 10 * 60 * 1000;

/**
 * The day a Coach plan bought now starts charging, when not at once: the
 * card is asked for now. A first Coach plan charges nothing for
 * COACH_TRIAL_DAYS, once per account. Someone on the earlier trial, given
 * without a card, keeps its end instead: paying early never costs them the
 * rest of it, unless it ends too soon for Stripe to wait. Undefined for
 * Supporter and for an account that had its free days: charged at once.
 */
export function coachPlanChargedFrom(
  offer: WebOffer,
  subscription: {
    coachTrialEndsAt: Date | null;
    coachTrialUsedAt: Date | null;
  } | null,
  now = new Date(),
): Date | undefined {
  if (offer !== Offer.COACH && offer !== Offer.COACH_PRO) return undefined;
  if (!subscription?.coachTrialUsedAt) {
    return new Date(now.getTime() + COACH_TRIAL_DAYS * 24 * HOUR);
  }
  const endsAt = subscription.coachTrialEndsAt;
  if (!endsAt || endsAt.getTime() - now.getTime() <= MIN_TRIAL_LEFT) {
    return undefined;
  }
  return endsAt;
}
