import { Offer, WebOffer } from '@openathlete/shared';

const HOUR = 60 * 60 * 1000;

/**
 * Stripe takes a trial end at least 48 hours away; a few minutes more
 * cover the time between this answer and the session Stripe creates.
 */
export const MIN_TRIAL_LEFT = 48 * HOUR + 10 * 60 * 1000;

/**
 * The end of a running Coach trial a Coach plan bought now should start
 * after: paying early never costs the coach the rest of their trial.
 * Undefined for Supporter, without a running trial, or when it ends too
 * soon for Stripe to wait (the plan then starts at once).
 */
export function coachTrialToKeep(
  offer: WebOffer,
  subscription: { coachTrialEndsAt: Date | null } | null,
  now = new Date(),
): Date | undefined {
  if (offer !== Offer.COACH && offer !== Offer.COACH_PRO) return undefined;
  const endsAt = subscription?.coachTrialEndsAt;
  if (!endsAt || endsAt.getTime() - now.getTime() <= MIN_TRIAL_LEFT) {
    return undefined;
  }
  return endsAt;
}
