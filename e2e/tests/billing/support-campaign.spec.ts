import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { setAccountAge, setPlan } from '../../support/billing';
import { signIn } from '../../support/browser';
import { BILLING_API_URL } from '../../support/env';

// The instance with billing runs a support campaign (docker-compose.yml):
// its banner on the home of the dashboard, on desktop and on a phone

test('a free account sees the campaign banner, and closes it for good', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  const current = () =>
    request
      .get(`${BILLING_API_URL}/subscription/current`, { headers })
      .then((response) => response.json());
  // Someone who just signed up, maybe invited by a coach, is not asked yet
  expect(await current()).toMatchObject({
    supportCampaign: { phase: 'running', banner: false },
  });
  setAccountAge(athlete.email, 20);
  // No funding tier is configured here: the banner shows no figure
  expect(await current()).toMatchObject({
    supportCampaign: { phase: 'running', coveragePercent: null, banner: true },
  });

  await signIn(page, athlete);
  // The calendar on a large screen, Today on a phone
  await page.goto('/dashboard');
  const banner = page.locator('[data-support-campaign]');
  await expect(banner).toContainText('OpenAthlete is funded by its users');
  await expect(banner.getByRole('button', { name: 'Take part' })).toBeVisible();

  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith('/user') &&
      response.request().method() === 'PATCH',
  );
  await banner.getByRole('button', { name: 'Close' }).click();
  await expect(banner).toHaveCount(0);
  expect((await saved).ok()).toBe(true);

  // The server remembers, on every device
  expect(await current()).toMatchObject({
    supportCampaign: { phase: 'running', banner: false },
  });
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(banner).toHaveCount(0);
});

test('the banner opens the offer on the spot, which remembers where from', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  setAccountAge(athlete.email, 20);
  await signIn(page, athlete);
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

  await page.goto('/dashboard');
  await page
    .locator('[data-support-campaign]')
    .getByRole('button', { name: 'Take part' })
    .click();
  // No detour through the settings
  await expect(page).not.toHaveURL(/tab=subscription/);
  const offer = page.getByRole('dialog');
  // The long yearly label wraps on a phone: the sheet never scrolls sideways
  await expect(
    offer.getByRole('button', { name: /billed €50\/year/ }),
  ).toBeVisible();
  expect(
    await offer.evaluate((sheet) => sheet.scrollWidth <= sheet.clientWidth),
  ).toBe(true);
  await offer.getByRole('checkbox').check();
  await offer.getByRole('button', { name: /Become a Supporter/ }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ source: 'campaign_banner' });
});

test('a Supporter is never asked', async ({ page, request }) => {
  const athlete = await createAthlete(request);
  setPlan(athlete.email, 'supporter');
  const current = await request.get(`${BILLING_API_URL}/subscription/current`, {
    headers: apiHeaders(undefined, athlete.accessToken),
  });
  expect(await current.json()).toMatchObject({ supportCampaign: null });

  await signIn(page, athlete);
  await page.goto('/dashboard');
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[data-support-campaign]')).toHaveCount(0);
});
