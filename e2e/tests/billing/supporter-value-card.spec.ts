import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { BILLING_API_URL } from '../../support/env';

// The support card after a moment of value. This instance runs a support
// campaign all the time (docker-compose.yml), during which the server never
// gives the card: the app is shown one as the server would outside of it.

test('the support card leads to the offer, and closes for good', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const current = await request.get(`${BILLING_API_URL}/subscription/current`, {
    headers: apiHeaders(undefined, athlete.accessToken),
  });
  // Never during a campaign
  expect(await current.json()).toMatchObject({ supporterValueCard: null });

  await page.route('**/subscription/current', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        supportCampaign: null,
        supporterValueCard: { moment: 'import_done', coveragePercent: 34 },
      },
    });
  });
  await signIn(page, athlete);
  // The calendar on a large screen, Today on a phone
  await page.goto('/dashboard');
  const card = page.locator('[data-supporter-value-card="import_done"]');
  await expect(card).toContainText('Your history is in.');
  await expect(card).toContainText('34% of the server costs');
  await expect(
    card.getByRole('link', { name: 'Become a Supporter' }),
  ).toHaveAttribute(
    'href',
    '/dashboard/settings?tab=subscription&source=value_moment',
  );

  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith('/user') &&
      response.request().method() === 'PATCH',
  );
  await card.getByRole('button', { name: 'Close' }).click();
  await expect(card).toHaveCount(0);
  const response = await saved;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON()).toMatchObject({
    supporterValueCardDismissed: true,
  });
});
