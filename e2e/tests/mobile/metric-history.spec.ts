import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';

test.use({ storageState: { cookies: [], origins: [] } });

test('browses earlier sleep values inside the metric screen on a phone', async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  for (const date of [
    '2024-01-31',
    '2024-02-01',
    '2024-02-02',
    '2024-02-03',
    '2024-02-04',
    '2024-02-05',
  ]) {
    const response = await request.post(`${API_URL}/metric`, {
      headers,
      data: { type: 'SLEEP_DURATION', date, value: 7.5 },
    });
    expect(response.status()).toBe(201);
  }
  await signIn(page, athlete);
  await page.goto('/dashboard/metrics');
  await page.locator('[data-metric-row="SLEEP_DURATION"]').click();
  const detail = page.locator('[data-metric-detail="SLEEP_DURATION"]');
  const history = detail.locator('[data-metric-history]');
  await history.getByRole('button', { name: 'Browse history (6)' }).click();
  await history.getByRole('button', { name: 'Previous month' }).click();
  const row = history.locator('[data-metric-day="2024-01-31"]');
  await expect(row).toContainText('7 h 30');
  await row.getByRole('button', { name: /^Edit the value/ }).click();
  await expect(detail.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await detail.getByRole('button', { name: 'Cancel' }).click();
  await expect(row).toBeInViewport();
  expect(
    await detail.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
});
