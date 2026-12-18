import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { setAccountAge, setPlan } from '../../support/billing';
import { signIn } from '../../support/browser';
import { BILLING_API_URL } from '../../support/env';

// The instance with billing runs a support campaign that began long ago
// (docker-compose.yml): its letter is out, for accounts of a month or more.
// It comes once, in full screen, on desktop and on a phone

test('the letter comes once to an account that knows the app, and leads to the offer', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  setAccountAge(athlete.email, 45);
  const headers = apiHeaders(undefined, athlete.accessToken);
  const letter = () =>
    request
      .get(`${BILLING_API_URL}/subscription/current`, { headers })
      .then((response) => response.json())
      .then(
        (current: { supportCampaign: { letter: unknown } | null }) =>
          current.supportCampaign?.letter,
      );
  // The campaign of this stack began in 2000: it asks for the year after
  expect(await letter()).toEqual({ activities: 0, nextYear: 2001 });

  await signIn(page, athlete);
  await page.goto('/dashboard');
  const dialog = page.locator('[data-support-letter]');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(
    'Why OpenAthlete will never show you an ad',
  );
  await expect(dialog).toContainText('I build OpenAthlete on my own');
  await expect(dialog).toContainText('help it stay independent in 2001');
  // The yearly price; the one-time payment only once Stripe can take it
  await expect(dialog).toContainText('€50 for the year.');
  await expect(dialog).not.toContainText('just once');
  // No activity this year, no funding tier here: neither sentence
  await expect(dialog).not.toContainText('synced');
  await expect(dialog).not.toContainText('cover');
  await expect(dialog).toContainText('Tristan');
  // Nothing spills out of the screen
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  // Shown: recorded at once, whatever the reader does next
  await expect.poll(letter).toBeNull();

  await dialog
    .getByRole('button', { name: 'I support OpenAthlete for 2001' })
    .click();
  await expect(page).toHaveURL(/tab=subscription&source=support_letter/);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /Yearly/ })).toBeChecked();

  // Never a second time
  await page.goto('/dashboard');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  await expect(dialog).toHaveCount(0);
});

test('"Not this year" closes the letter for good', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  setAccountAge(athlete.email, 45);
  await signIn(page, athlete);
  await page.goto('/dashboard');

  const dialog = page.locator('[data-support-letter]');
  await dialog.getByRole('button', { name: 'Not this year' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).not.toHaveURL(/tab=subscription/);

  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  await expect(dialog).toHaveCount(0);
});

test('a new account and a Supporter get no letter', async ({
  page,
  request,
}) => {
  const current = (accessToken: string) =>
    request
      .get(`${BILLING_API_URL}/subscription/current`, {
        headers: apiHeaders(undefined, accessToken),
      })
      .then((response) => response.json());

  // Three weeks old: the banner, not the letter
  const recent = await createAthlete(request);
  setAccountAge(recent.email, 21);
  expect(await current(recent.accessToken)).toMatchObject({
    supportCampaign: { banner: true, letter: null },
  });

  const supporter = await createAthlete(request);
  setAccountAge(supporter.email, 400);
  setPlan(supporter.email, 'supporter');
  expect(await current(supporter.accessToken)).toMatchObject({
    supportCampaign: null,
  });

  await signIn(page, supporter);
  await page.goto('/dashboard');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  await expect(page.locator('[data-support-letter]')).toHaveCount(0);
});
