import { describe, expect, it } from 'vitest';

import {
  COACH_TRIAL_ENTITLEMENTS,
  OFFERS,
  Offer,
  WEB_OFFERS,
  clubHasRoom,
  clubLimits,
  effectiveEntitlements,
  entitlementsOf,
  stripePricesOf,
} from './entitlements';
import { BillingInterval, PAID_PLANS, isPaidPlan } from './subscription.types';

const rights = (input: Parameters<typeof effectiveEntitlements>[0]) => {
  const { maxCoachedAthletes, coachTools, supporterPerks, hostedAi } =
    effectiveEntitlements(input);
  return { maxCoachedAthletes, coachTools, supporterPerks, hostedAi };
};

describe('the offers table', () => {
  it('limits coaching by offer: 5 free and for Supporter, 15 for Coach, none for Coach Pro', () => {
    expect(OFFERS[Offer.FREE].maxCoachedAthletes).toBe(5);
    expect(OFFERS[Offer.SUPPORTER].maxCoachedAthletes).toBe(5);
    expect(OFFERS[Offer.SUPPORTER].coachTools).toBe(false);
    expect(OFFERS[Offer.COACH].maxCoachedAthletes).toBe(15);
    expect(OFFERS[Offer.COACH_PRO].maxCoachedAthletes).toBeNull();
    for (const offer of [Offer.COACH, Offer.COACH_PRO]) {
      expect(OFFERS[offer].coachTools).toBe(true);
      expect(OFFERS[offer].supporterPerks).toBe(true);
      expect(OFFERS[offer].extraCoachPrices).toBeNull();
    }
  });

  it('names the Stripe prices of the coach plans by their lookup keys', () => {
    expect(stripePricesOf(Offer.COACH).map((price) => price.lookupKey)).toEqual(
      ['coach_1200_month', 'coach_12000_year'],
    );
    expect(
      stripePricesOf(Offer.COACH_PRO).map((price) => price.lookupKey),
    ).toEqual(['coach_pro_2900_month', 'coach_pro_29000_year']);
    // Nothing but Supporter is paid once
    expect(OFFERS[Offer.COACH].prices?.[BillingInterval.ONCE]).toBeUndefined();
    expect(WEB_OFFERS).toEqual([Offer.SUPPORTER, Offer.COACH, Offer.COACH_PRO]);
  });

  it('counts every paid plan as one that supports the project', () => {
    expect([...PAID_PLANS]).toEqual(['SUPPORTER', 'COACH', 'COACH_PRO']);
    expect(isPaidPlan('COACH_PRO')).toBe(true);
    expect(isPaidPlan('FREE')).toBe(false);
    expect(isPaidPlan(null)).toBe(false);
  });
});

describe('effectiveEntitlements', () => {
  it('gives each offer its own rights', () => {
    expect(rights({ offer: Offer.FREE })).toEqual({
      maxCoachedAthletes: 5,
      coachTools: false,
      supporterPerks: false,
      hostedAi: false,
    });
    expect(rights({ offer: Offer.SUPPORTER })).toEqual({
      maxCoachedAthletes: 5,
      coachTools: false,
      supporterPerks: true,
      hostedAi: true,
    });
    expect(rights({ offer: Offer.COACH }).maxCoachedAthletes).toBe(15);
    expect(rights({ offer: Offer.COACH_PRO }).maxCoachedAthletes).toBeNull();
  });

  it('keeps the coaching rights of a subscription from before the Coach plans', () => {
    expect(rights({ offer: Offer.SUPPORTER, legacyCoaching: true })).toEqual({
      maxCoachedAthletes: null,
      coachTools: true,
      supporterPerks: true,
      hostedAi: true,
    });
    // ...for as long as it runs: a lapsed subscription is a free account
    expect(rights({ offer: Offer.FREE, legacyCoaching: true })).toEqual(
      rights({ offer: Offer.FREE }),
    );
  });

  it('keeps a founder’s rights, whatever offer they move to', () => {
    expect(entitlementsOf(Offer.SUPPORTER, true).coachTools).toBe(true);
    for (const offer of [Offer.SUPPORTER, Offer.COACH, Offer.COACH_PRO]) {
      expect(rights({ offer, isFounder: true })).toMatchObject({
        maxCoachedAthletes: null,
        coachTools: true,
      });
      expect(rights({ offer, legacyCoaching: true })).toMatchObject({
        maxCoachedAthletes: null,
        coachTools: true,
      });
    }
    expect(rights({ offer: Offer.FREE, isFounder: true })).toEqual(
      rights({ offer: Offer.FREE }),
    );
  });

  it('gives a free account the Coach plan during its trial, without the hosted AI', () => {
    expect(COACH_TRIAL_ENTITLEMENTS.hostedAi).toBe(false);
    expect(rights({ offer: Offer.FREE, coachTrial: true })).toEqual({
      maxCoachedAthletes: 15,
      coachTools: true,
      supporterPerks: true,
      hostedAi: false,
    });
  });

  it('takes the most generous of what is paid, kept and tried', () => {
    // A Supporter on trial keeps the AI they pay for
    expect(rights({ offer: Offer.SUPPORTER, coachTrial: true })).toEqual({
      maxCoachedAthletes: 15,
      coachTools: true,
      supporterPerks: true,
      hostedAi: true,
    });
    // A trial never lowers what someone already has
    expect(
      rights({ offer: Offer.COACH_PRO, coachTrial: true }).maxCoachedAthletes,
    ).toBeNull();
    expect(
      rights({ offer: Offer.SUPPORTER, legacyCoaching: true, coachTrial: true })
        .maxCoachedAthletes,
    ).toBeNull();
  });
});

describe('club limits', () => {
  it('lets a free club have 30 athletes and 3 staff, a Club plan 150 and any staff', () => {
    expect(clubLimits('free')).toEqual({ athlete: 30, staff: 3 });
    expect(clubLimits('club')).toEqual({ athlete: 150, staff: null });
    expect(OFFERS[Offer.CLUB].prices).toEqual({
      [BillingInterval.YEAR]: [15000],
    });
  });

  it('refuses only the member beyond the limit', () => {
    expect(clubHasRoom('free', 'athlete', 29)).toBe(true);
    expect(clubHasRoom('free', 'athlete', 30)).toBe(false);
    // A club already over its limit is not closed: it just takes no more
    expect(clubHasRoom('free', 'athlete', 45)).toBe(false);
    expect(clubHasRoom('free', 'staff', 2)).toBe(true);
    expect(clubHasRoom('free', 'staff', 3)).toBe(false);
    expect(clubHasRoom('club', 'athlete', 149)).toBe(true);
    expect(clubHasRoom('club', 'athlete', 150)).toBe(false);
    expect(clubHasRoom('club', 'staff', 400)).toBe(true);
  });
});
