import { Offer } from '@openathlete/shared';

import { coachTrialToKeep } from './coach-trial-checkout';

const NOW = new Date('2026-11-27T10:00:00Z');
const inHours = (hours: number) =>
  new Date(NOW.getTime() + hours * 60 * 60 * 1000);

describe('coachTrialToKeep', () => {
  it('keeps a trial that ends in more than 48 hours, for both Coach plans', () => {
    const trial = { coachTrialEndsAt: inHours(30 * 24) };
    expect(coachTrialToKeep(Offer.COACH, trial, NOW)).toEqual(inHours(720));
    expect(coachTrialToKeep(Offer.COACH_PRO, trial, NOW)).toEqual(inHours(720));
  });

  it('starts the plan at once when the trial ends too soon for Stripe', () => {
    expect(
      coachTrialToKeep(Offer.COACH, { coachTrialEndsAt: inHours(48) }, NOW),
    ).toBeUndefined();
    expect(
      coachTrialToKeep(Offer.COACH, { coachTrialEndsAt: inHours(49) }, NOW),
    ).toEqual(inHours(49));
  });

  it('never applies to Supporter, to an ended trial or without one', () => {
    const trial = { coachTrialEndsAt: inHours(300) };
    expect(coachTrialToKeep(Offer.SUPPORTER, trial, NOW)).toBeUndefined();
    expect(
      coachTrialToKeep(Offer.COACH, { coachTrialEndsAt: inHours(-5) }, NOW),
    ).toBeUndefined();
    expect(
      coachTrialToKeep(Offer.COACH, { coachTrialEndsAt: null }, NOW),
    ).toBeUndefined();
    expect(coachTrialToKeep(Offer.COACH, null, NOW)).toBeUndefined();
  });
});
