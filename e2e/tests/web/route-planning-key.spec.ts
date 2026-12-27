import { expect, test } from '@playwright/test';

import { createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';

test.use({ storageState: { cookies: [], origins: [] } });

test('an athlete saves their routing key, sees what is left and removes it', async ({
  page,
  request,
}) => {
  // The key and openrouteservice are played: no account, no outside request
  const disconnected = {
    state: 'disconnected',
    keyHint: null,
    quotas: [],
    checkedAt: null,
  };
  const quota = (use: string, limit: number, remaining: number) => ({
    use,
    limit,
    remaining,
    resetsAt: new Date(Date.now() + 5 * 3600_000).toISOString(),
  });
  const connected = {
    state: 'connected',
    keyHint: '••••1234',
    quotas: [
      quota('directions', 2000, 1874),
      quota('geocoding', 3000, 120),
      quota('snapping', 2000, 0),
    ],
    checkedAt: new Date().toISOString(),
  };
  let status: typeof disconnected | typeof connected = disconnected;
  await page.route('**/routing-service', async (route) => {
    const method = route.request().method();
    if (method === 'PUT') {
      const { apiKey } = route.request().postDataJSON();
      if (apiKey !== 'right-key-1234') {
        return route.fulfill({
          status: 400,
          json: { message: 'ROUTING_KEY_REJECTED' },
        });
      }
      status = connected;
    }
    if (method === 'DELETE') status = disconnected;
    return route.fulfill({ json: status });
  });

  await signIn(page, await createAthlete(request));
  await page.goto('/dashboard/settings?tab=connectors');
  const section = page.locator('[data-route-planning]');
  await section.getByLabel('Your key').fill('wrong-key-9999');
  await section.getByRole('button', { name: 'Check and save' }).click();
  await expect(section.getByRole('alert')).toContainText("isn't accepted");
  await section.getByLabel('Your key').fill('right-key-1234');
  await section.getByRole('button', { name: 'Check and save' }).click();
  await expect(section.getByText('Your key works')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await section.getByRole('button', { name: 'How much is left' }).click();
  await expect(section.getByText('1,874 of 2,000 left')).toBeVisible();
  await expect(section.getByText('Used up')).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  await section.getByRole('button', { name: 'Remove' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Remove', exact: true })
    .click();
  await expect(section.getByLabel('Your key')).toBeVisible();
});
