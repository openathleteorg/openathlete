import { Offer } from '@openathlete/shared';

import { coachPlanChargedFrom } from './coach-trial-checkout';

const NOW = new Date('2026-12-20T10:00:00Z');
const inHours = (hours: number) =>
  new Date(NOW.getTime() + hours * 60 * 60 * 1000);
const never = { coachTrialUsedAt: null, coachTrialEndsAt: null };
const had = (endsAt: Date | null) => ({
  coachTrialUsedAt: inHours(-100),
  coachTrialEndsAt: endsAt,
});

describe('coachPlanChargedFrom', () => {
  it('charges a first Coach plan nothing for 30 days', () => {
    expect(coachPlanChargedFrom(Offer.COACH, never, NOW)).toEqual(inHours(720));
    expect(coachPlanChargedFrom(Offer.COACH_PRO, never, NOW)).toEqual(
      inHours(720),
    );
    // No subscription row yet
    expect(coachPlanChargedFrom(Offer.COACH, null, NOW)).toEqual(inHours(720));
  });

  it('gives the free days once per account', () => {
    // After days without a charge, or after the earlier trial without a card
    expect(coachPlanChargedFrom(Offer.COACH, had(null), NOW)).toBeUndefined();
    expect(
      coachPlanChargedFrom(Offer.COACH, had(inHours(-5)), NOW),
    ).toBeUndefined();
  });

  it('keeps the end of a running trial given without a card', () => {
    expect(coachPlanChargedFrom(Offer.COACH, had(inHours(300)), NOW)).toEqual(
      inHours(300),
    );
  });

  it('charges at once when that trial ends too soon for Stripe to wait', () => {
    expect(
      coachPlanChargedFrom(Offer.COACH, had(inHours(48)), NOW),
    ).toBeUndefined();
    expect(coachPlanChargedFrom(Offer.COACH, had(inHours(49)), NOW)).toEqual(
      inHours(49),
    );
  });

  it('never delays Supporter', () => {
    expect(coachPlanChargedFrom(Offer.SUPPORTER, never, NOW)).toBeUndefined();
  });
});
