import { describe, expect, it, vi } from 'vitest';

import { BillingInterval } from '@openathlete/shared';

import { freePlanSections, priceWithDiscount } from './subscription-page';

vi.mock('@/paraglide/runtime', () => ({ getLocale: () => 'en' }));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      get: (_, key: string) => (params?: Record<string, unknown>) =>
        params ? `${key}${JSON.stringify(params)}` : key,
    },
  ),
}));

const coaching = (athletes: number, status = 'available') => ({
  athletes,
  legacy: false,
  plansAvailable: true,
  trial: { status, endsAt: null, unseen: false },
});
const sub = (over: object) =>
  ({ plan: 'FREE', entitled: true, coaching: coaching(0), ...over }) as never;

describe('freePlanSections', () => {
  it('puts the Coach plans first for someone who coaches, whatever the space', () => {
    expect(freePlanSections(sub({ coaching: coaching(3) }), false)).toEqual([
      'coach',
      'supporter',
    ]);
  });

  it('never puts them first for someone without athletes, even in the coach space', () => {
    expect(freePlanSections(sub({}), true)).toEqual(['supporter', 'coach']);
    expect(freePlanSections(sub({}), false)).toEqual(['supporter']);
  });

  it('offers no Supporter during the trial, which gives its perks already', () => {
    expect(
      freePlanSections(sub({ coaching: coaching(6, 'running') }), false),
    ).toEqual(['coach']);
  });
});

describe('priceWithDiscount', () => {
  const end = new Date('2027-11-27T10:00:00Z');

  it('says the first year at the code’s price, then the plan’s', () => {
    expect(
      priceWithDiscount(
        {
          amountCents: 12000,
          discount: { amountCents: 6000, endsAt: end },
          currentPeriodEnd: end,
        },
        BillingInterval.YEAR,
      ),
    ).toBe(
      'subscription_discount_first_year{"discounted":"€60","price":"supporter_price_year{\\"price\\":\\"120\\"}"}',
    );
  });

  it('gives the end date when the code does not match the first year', () => {
    expect(
      priceWithDiscount(
        {
          amountCents: 1200,
          discount: { amountCents: 600, endsAt: end },
          currentPeriodEnd: new Date('2026-12-27T10:00:00Z'),
        },
        BillingInterval.MONTH,
      ),
    ).toMatch(
      /^subscription_discount_until\{"discounted":"supporter_price_month/,
    );
  });

  it('is the plan’s price without a code', () => {
    expect(
      priceWithDiscount(
        { amountCents: 12000, discount: null, currentPeriodEnd: end },
        BillingInterval.YEAR,
      ),
    ).toBe('supporter_price_year{"price":"120"}');
  });
});
