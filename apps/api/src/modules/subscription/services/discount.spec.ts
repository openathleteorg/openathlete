import Stripe from 'stripe';

import { discountOf } from './subscription.service';

const sub = (discounts: unknown[]) =>
  ({ discounts }) as unknown as Stripe.Subscription;
const END = 1827338504;

describe('discountOf', () => {
  it('gives the price while a percentage code runs, and its end', () => {
    expect(
      discountOf(
        sub([{ end: END, source: { coupon: { percent_off: 50 } } }]),
        12000,
      ),
    ).toEqual({
      discountAmountCents: 6000,
      discountEndsAt: new Date(END * 1000),
    });
  });

  it('takes an amount off, never below nothing', () => {
    expect(
      discountOf(
        sub([{ end: null, source: { coupon: { amount_off: 15000 } } }]),
        12000,
      ),
    ).toEqual({ discountAmountCents: 0, discountEndsAt: null });
  });

  it('clears the discount once none applies', () => {
    expect(discountOf(sub([]), 12000)).toEqual({
      discountAmountCents: null,
      discountEndsAt: null,
    });
  });

  it('changes nothing when Stripe named the discount without its coupon', () => {
    expect(discountOf(sub(['di_1']), 12000)).toEqual({});
  });
});
