import { type Page, expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { setPlan } from '../../support/billing';
import { signIn } from '../../support/browser';
import { BILLING_API_URL } from '../../support/env';

// The instance with billing (stripe-mock): Supporter by a one-time payment,
// which buys twelve months and never renews. The checkout call is
// intercepted, since stripe-mock knows no lookup key

/**
 * Makes the app believe Stripe has the price of a one-time payment, which
 * the API reads from the catalogue: stripe-mock has none.
 */
async function withOncePrice(page: Page) {
  await page.route('**/subscription/current', async (route) => {
    try {
      const response = await route.fetch();
      const current = (await response.json()) as Record<string, unknown>;
      await route.fulfill({
        response,
        json: { ...current, oncePaymentAvailable: true },
      });
    } catch {
      // The page moved on, or the test ended, while the call was in flight
    }
  });
}

/** Answers the checkout call and keeps what the app sent */
async function interceptCheckout(page: Page) {
  const sent: Record<string, unknown>[] = [];
  await page.route('**/subscription/checkout', async (route) => {
    sent.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({
      json: {
        sessionId: 'cs_test_e2e',
        url: `${new URL(page.url()).origin}/dashboard/settings?tab=subscription&canceled=true`,
      },
    });
  });
  return sent;
}

test('the offer has a third way to pay: once, for twelve months', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  await withOncePrice(page);
  const sent = await interceptCheckout(page);
  await page.goto('/dashboard/settings?tab=subscription');

  const once = page.getByRole('radio', { name: /Once/ });
  await expect(once).toContainText('€50 once');
  await expect(once).toContainText(
    '12 months of Supporter, no subscription and no renewal',
  );
  // The yearly price stays the one picked
  await expect(page.getByRole('radio', { name: /Yearly/ })).toBeChecked();

  await once.click();
  // One amount, and words that speak of no subscription
  await expect(
    page.getByRole('button', { name: 'I want to give more' }),
  ).toHaveCount(0);
  await expect(page.getByText('ask for my perks to start')).toBeVisible();
  await expect(page.getByText('Nothing renews')).toBeVisible();

  await page.getByRole('checkbox').check();
  await page
    .getByRole('button', { name: 'Become a Supporter · €50 once' })
    .click();
  await expect(page).toHaveURL(/canceled=true/);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    interval: 'once',
    amountCents: 5000,
    acceptTerms: true,
    source: 'subscription_settings',
  });
});

test('a one-time Supporter sees when it ends, nothing to cancel, and can extend', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  setPlan(athlete.email, 'once');
  await signIn(page, athlete);
  await withOncePrice(page);
  const sent = await interceptCheckout(page);
  await page.goto('/dashboard/settings?tab=subscription');

  const support = page.locator('[data-once-support]');
  await expect(support).toContainText(/Support active until \w+ \d+, \d{4}/);
  await expect(support).toContainText('nothing renews by itself');
  await expect(page.getByText('€50 once')).toBeVisible();
  // Nothing renews: no subscription to cancel, change or manage
  await expect(
    page.getByRole('button', { name: 'Cancel subscription' }),
  ).toHaveCount(0);
  await expect(page.getByText('Change your contribution')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /Yearly/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Extend by a year' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('12 more months');
  await expect(dialog).toContainText('you accept the terms of sale');
  await expect(
    dialog.getByRole('link', { name: /terms of sale/i }),
  ).toHaveAttribute('href', /\/terms-of-sale$/);
  await dialog.getByRole('button', { name: 'Extend by a year' }).click();
  await expect(page).toHaveURL(/canceled=true/);
  expect(sent[0]).toMatchObject({
    interval: 'once',
    amountCents: 5000,
    acceptTerms: true,
    source: 'once_extend',
  });
});

test('a one-time payment stops giving the perks when its months end', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  setPlan(athlete.email, 'once', { endsInDays: -1 });

  // The row still says active: the job that settles it has not passed
  const current = await request.get(`${BILLING_API_URL}/subscription/current`, {
    headers: apiHeaders(undefined, athlete.accessToken),
  });
  expect(await current.json()).toMatchObject({
    plan: 'SUPPORTER',
    billingInterval: 'once',
    status: 'canceled',
    supporterPerks: false,
  });

  // Free again: the offer is back, with its three ways to pay
  await signIn(page, athlete);
  await withOncePrice(page);
  await page.goto('/dashboard/settings?tab=subscription');
  await expect(page.getByRole('radio', { name: /Once/ })).toBeVisible();
  await expect(page.locator('[data-once-support]')).toHaveCount(0);
});

test('the one-time payment is not offered while Stripe has no price for it', async ({
  page,
  request,
}) => {
  // The state of this stack: stripe-mock knows none of our lookup keys
  const athlete = await createAthlete(request);
  const current = await request.get(`${BILLING_API_URL}/subscription/current`, {
    headers: apiHeaders(undefined, athlete.accessToken),
  });
  expect(await current.json()).toMatchObject({ oncePaymentAvailable: false });

  await signIn(page, athlete);
  await page.goto('/dashboard/settings?tab=subscription');
  await expect(page.getByRole('radio', { name: /Yearly/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: /Monthly/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Once/ })).toHaveCount(0);

  // Nor can a one-time Supporter extend into a dead end
  setPlan(athlete.email, 'once');
  await page.reload();
  await expect(page.locator('[data-once-support]')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Extend by a year' }),
  ).toHaveCount(0);
});

test('a subscription is refused over a one-time payment still running, and the reverse', async ({
  request,
}) => {
  const checkout = (accessToken: string, interval: string) =>
    request.post(`${BILLING_API_URL}/subscription/checkout`, {
      headers: apiHeaders(undefined, accessToken),
      data: {
        interval,
        acceptTerms: true,
        successUrl: 'https://app.test/ok',
        cancelUrl: 'https://app.test/back',
      },
    });

  const once = await createAthlete(request);
  setPlan(once.email, 'once');
  const subscribing = await checkout(once.accessToken, 'year');
  expect(subscribing.status()).toBe(409);
  expect(await subscribing.json()).toMatchObject({
    message: 'ONCE_PAYMENT_RUNNING',
  });

  const subscriber = await createAthlete(request);
  setPlan(subscriber.email, 'supporter');
  const paying = await checkout(subscriber.accessToken, 'once');
  expect(paying.status()).toBe(409);
  expect(await paying.json()).toMatchObject({ message: 'ALREADY_SUPPORTER' });
});
