import { type Page, expect, test } from '@playwright/test';

import { createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';

// The instance with billing (stripe-mock): the Supporter offer of the
// subscription page, on desktop and on a phone. The checkout call is
// intercepted, since stripe-mock knows no lookup key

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

test('the offer shows one yearly price, picked, and asks for the terms on a click', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  const sent = await interceptCheckout(page);
  await page.goto('/dashboard/settings?tab=subscription');

  const yearly = page.getByRole('radio', { name: /Yearly/ });
  await expect(yearly).toBeChecked();
  // Yearly reads as its monthly cost, with what is billed, and the Lab
  // comes first among the perks, with a glimpse of it
  await expect(yearly).toContainText('€4.17/month');
  await expect(yearly).toContainText('Billed €50/year');
  const offer = page.locator('[data-supporter-offer]');
  await expect(offer.getByRole('listitem').first()).toContainText('The Lab');
  await expect(offer.locator('[data-lab-glimpse]')).toBeVisible();
  await expect(page.getByRole('radio', { name: /Monthly/ })).toContainText(
    '€5/month',
  );
  // The higher tiers show on request only, and none is suggested
  await expect(page.getByText('€80/year')).toHaveCount(0);
  await expect(page.getByText('Suggested')).toHaveCount(0);
  // The Supporter count stays out while it is small
  await expect(page.locator('[data-supporter-gauge]')).toHaveCount(0);

  // The button names the price and answers at once
  const cta = page.getByRole('button', {
    name: 'Become a Supporter · €4.17/month, billed €50/year',
  });
  await expect(cta).toBeEnabled();
  await cta.click();
  await expect(page.getByRole('alert')).toContainText('Tick the box');
  expect(sent).toEqual([]);

  await page.getByRole('checkbox').check();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await cta.click();
  await expect(page).toHaveURL(/canceled=true/);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    interval: 'year',
    amountCents: 5000,
    acceptTerms: true,
    // Where the offer was shown travels to the payment, for the funnels
    source: 'subscription_settings',
  });
});

test('the offer checks out the monthly price, and a higher tier on request', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  const sent = await interceptCheckout(page);
  await page.goto('/dashboard/settings?tab=subscription');

  await page.getByRole('radio', { name: /Monthly/ }).click();
  await page.getByRole('checkbox').check();
  await page
    .getByRole('button', { name: 'Become a Supporter · €5/month' })
    .click();
  await expect(page).toHaveURL(/canceled=true/);
  expect(sent[0]).toMatchObject({ interval: 'month', amountCents: 500 });

  await page.getByRole('button', { name: 'I want to give more' }).click();
  await page.getByRole('radio', { name: '€120/year' }).click();
  await page.getByRole('checkbox').check();
  await page
    .getByRole('button', {
      name: 'Become a Supporter · €10/month, billed €120/year',
    })
    .click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject({ interval: 'year', amountCents: 12000 });
});
