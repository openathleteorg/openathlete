import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { setPlan } from '../../support/billing';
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
  // No funding tier is configured here: the banner shows no figure
  expect(await current()).toMatchObject({
    supportCampaign: { phase: 'running', coveragePercent: null, banner: true },
  });

  await signIn(page, athlete);
  // The calendar on a large screen, Today on a phone
  await page.goto('/dashboard');
  const banner = page.locator('[data-support-campaign]');
  await expect(banner).toContainText('OpenAthlete is funded by its users');
  await expect(banner.getByRole('link', { name: 'Take part' })).toHaveAttribute(
    'href',
    '/dashboard/settings?tab=subscription&source=campaign_banner',
  );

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

test('the banner leads to the offer, which remembers where from', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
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
    .getByRole('link', { name: 'Take part' })
    .click();
  await expect(page).toHaveURL(/tab=subscription/);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: /Become a Supporter/ }).click();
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
