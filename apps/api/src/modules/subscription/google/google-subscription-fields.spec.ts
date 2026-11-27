import { BadRequestException } from '@nestjs/common';

import {
  BillingInterval,
  GOOGLE_SUPPORTER_PRODUCTS,
  Offer,
  appleProductFor,
  googleProductFor,
  googleSupporterProduct,
  tierPrices,
} from '@openathlete/shared';

import { googleSubscriptionFields } from '../services/subscription.service';
import { googlePurchase } from './google-play.fixture';

describe('the Google Play products', () => {
  it('has a base plan for every tier the App Store sells, and no other', () => {
    for (const interval of [BillingInterval.MONTH, BillingInterval.YEAR]) {
      for (const amountCents of tierPrices(Offer.SUPPORTER, interval)) {
        expect(googleProductFor(interval, amountCents)).not.toBeNull();
        expect(appleProductFor(interval, amountCents)).not.toBeNull();
      }
    }
    expect(GOOGLE_SUPPORTER_PRODUCTS).toHaveLength(6);
    // The one-time payment is sold on the web only
    expect(googleProductFor(BillingInterval.ONCE, 5000)).toBeNull();
  });

  it('names its base plans by interval and amount, as Google Play allows', () => {
    expect(googleProductFor(BillingInterval.YEAR, 8000)?.basePlanId).toBe(
      'year-8000',
    );
    for (const { basePlanId } of GOOGLE_SUPPORTER_PRODUCTS) {
      expect(basePlanId).toMatch(/^[a-z0-9][a-z0-9-]{0,62}$/);
    }
  });

  it('reads a base plan back, and only of our subscription', () => {
    expect(googleSupporterProduct('supporter', 'month-1200')).toEqual({
      basePlanId: 'month-1200',
      interval: BillingInterval.MONTH,
      amountCents: 1200,
    });
    expect(googleSupporterProduct('supporter', 'month-999')).toBeNull();
    expect(googleSupporterProduct('something-else', 'month-500')).toBeNull();
  });
});

describe('googleSubscriptionFields', () => {
  const now = new Date('2027-01-10T12:00:00Z');
  const fields = (overrides: Parameters<typeof googlePurchase>[0] = {}) =>
    googleSubscriptionFields('tok-1', googlePurchase(overrides), now);

  it('gives Supporter for the paid period of the base plan', () => {
    expect(fields()).toEqual({
      plan: 'SUPPORTER',
      provider: 'google',
      billingInterval: 'year',
      amountCents: 5000,
      currency: 'eur',
      status: 'active',
      currentPeriodStart: new Date('2026-12-12T10:00:00Z'),
      currentPeriodEnd: new Date('2027-12-12T10:00:00Z'),
      trialEnd: null,
      cancelAtPeriodEnd: false,
      googlePurchaseToken: 'tok-1',
      googleOrderId: 'GPA.1234-5678-9012-34567',
    });
    expect(fields({ basePlanId: 'month-800' })).toMatchObject({
      billingInterval: 'month',
      amountCents: 800,
    });
  });

  it('keeps access during the grace period, while Google retries the payment', () => {
    expect(
      fields({ subscriptionState: 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' }),
    ).toMatchObject({ status: 'active' });
  });

  it('keeps a cancelled subscription until its period ends, then stops', () => {
    expect(
      fields({
        subscriptionState: 'SUBSCRIPTION_STATE_CANCELED',
        autoRenew: false,
      }),
    ).toMatchObject({ status: 'active', cancelAtPeriodEnd: true });
    expect(
      fields({
        subscriptionState: 'SUBSCRIPTION_STATE_CANCELED',
        expiryTime: '2027-01-09T10:00:00Z',
      }),
    ).toMatchObject({ status: 'canceled' });
  });

  it('says so when auto-renewal is off, whatever the state says', () => {
    expect(fields({ autoRenew: false })).toMatchObject({
      status: 'active',
      cancelAtPeriodEnd: true,
    });
  });

  it('stops on hold, paused, expired, and at the end of the period whatever the state', () => {
    expect(
      fields({ subscriptionState: 'SUBSCRIPTION_STATE_ON_HOLD' }),
    ).toMatchObject({ status: 'past_due' });
    expect(
      fields({ subscriptionState: 'SUBSCRIPTION_STATE_PAUSED' }),
    ).toMatchObject({ status: 'canceled' });
    expect(
      fields({ subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED' }),
    ).toMatchObject({ status: 'canceled' });
    // A notification missed: the period ended
    expect(fields({ expiryTime: '2027-01-10T11:59:59Z' })).toMatchObject({
      status: 'canceled',
    });
  });

  it('stops at once when Google revokes or refunds: the expiry is moved back', () => {
    expect(
      fields({
        subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED',
        expiryTime: '2027-01-05T08:00:00Z',
      }),
    ).toMatchObject({
      status: 'canceled',
      currentPeriodEnd: new Date('2027-01-05T08:00:00Z'),
    });
  });

  it('reads the order from the line, or where older answers put it', () => {
    const purchase = googlePurchase();
    delete purchase.lineItems![0].latestSuccessfulOrderId;
    expect(
      googleSubscriptionFields(
        'tok-1',
        { ...purchase, latestOrderId: 'GPA.old' },
        now,
      ).googleOrderId,
    ).toBe('GPA.old');
    expect(
      googleSubscriptionFields('tok-1', purchase, now).googleOrderId,
    ).toBeNull();
  });

  it('gives nothing for a purchase not paid yet, or cancelled before it was', () => {
    expect(
      fields({
        subscriptionState: 'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED',
      }),
    ).toMatchObject({ status: 'canceled' });
    expect(
      fields({ subscriptionState: 'SUBSCRIPTION_STATE_PENDING' }),
    ).toMatchObject({ status: 'incomplete' });
  });

  it('refuses a product or a base plan that is not ours', () => {
    expect(() => fields({ basePlanId: 'lifetime' })).toThrow(
      BadRequestException,
    );
    expect(() =>
      googleSubscriptionFields(
        'tok-1',
        { ...googlePurchase(), lineItems: [] },
        now,
      ),
    ).toThrow('UNKNOWN_GOOGLE_PRODUCT');
  });
});
