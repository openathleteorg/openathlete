import { describe, expect, it } from 'vitest';

import { SubscriptionPlan, SubscriptionStatus } from '@openathlete/shared';

import { currentPlanOf, hasSupporterPerks } from './supporter';

describe('currentPlanOf', () => {
  it.each([SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIALING])(
    'is Supporter while the subscription is %s',
    (status) => {
      expect(currentPlanOf({ plan: SubscriptionPlan.SUPPORTER, status })).toBe(
        SubscriptionPlan.SUPPORTER,
      );
    },
  );

  it.each([
    SubscriptionStatus.CANCELED,
    SubscriptionStatus.PAST_DUE,
    SubscriptionStatus.INCOMPLETE,
  ])('is free once a Supporter subscription is %s', (status) => {
    expect(currentPlanOf({ plan: SubscriptionPlan.SUPPORTER, status })).toBe(
      SubscriptionPlan.FREE,
    );
  });
});

describe('hasSupporterPerks', () => {
  const free = {
    plan: SubscriptionPlan.FREE,
    status: SubscriptionStatus.ACTIVE,
  };

  it('follows what the API says, whatever the plan', () => {
    // Rights that do not come from the plan: a trial, a grant
    expect(hasSupporterPerks({ ...free, supporterPerks: true })).toBe(true);
    expect(hasSupporterPerks({ ...free, supporterPerks: false })).toBe(false);
  });

  it('reads the plan when the API does not say yet', () => {
    expect(hasSupporterPerks(free)).toBe(false);
    expect(
      hasSupporterPerks({
        plan: SubscriptionPlan.SUPPORTER,
        status: SubscriptionStatus.ACTIVE,
      }),
    ).toBe(true);
    expect(
      hasSupporterPerks({
        plan: SubscriptionPlan.SUPPORTER,
        status: SubscriptionStatus.CANCELED,
      }),
    ).toBe(false);
  });
});
