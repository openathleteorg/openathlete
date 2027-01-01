import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';

test.use({ storageState: { cookies: [], origins: [] } });

test('browses a metric by month and returns to the chosen day after editing', async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  const dates = [
    '2023-12-31',
    ...Array.from(
      { length: 29 },
      (_, i) => `2024-02-${String(i + 1).padStart(2, '0')}`,
    ),
    '2024-03-01',
  ];
  for (const date of dates) {
    const response = await request.post(`${API_URL}/metric`, {
      headers,
      data: { type: 'WEIGHT', date, value: 70 },
    });
    expect(response.status()).toBe(201);
  }
  await signIn(page, athlete);
  await page.goto('/dashboard/metrics');
  await page.locator('[data-metric-row="WEIGHT"]').click();
  const detail = page.locator('[data-metric-detail="WEIGHT"]');
  const history = detail.locator('[data-metric-history]');
  const rows = history.locator('[data-metric-day]');
  await expect(rows).toHaveCount(5);
  await history.getByRole('button', { name: 'Browse history (31)' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute('data-metric-day', '2024-03-01');
  const next = history.getByRole('button', { name: 'Next month' });
  const previous = history.getByRole('button', { name: 'Previous month' });
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(rows).toHaveCount(29);
  await expect(rows.first()).toHaveAttribute('data-metric-day', '2024-02-29');
  await previous.click();
  await expect(history.getByRole('status')).toBeVisible();
  await expect(rows).toHaveCount(0);
  await previous.click();
  await expect(previous).toBeDisabled();
  await expect(rows.first()).toHaveAttribute('data-metric-day', '2023-12-31');

  const jump = history.getByLabel('Go to a date');
  await jump.fill('2024-02-01');
  const entry = history.locator('[data-metric-day="2024-02-01"]');
  await expect(entry).toHaveAttribute('aria-current', 'date');
  await expect(entry).toBeInViewport();
  const edit = entry.getByRole('button', { name: /^Edit the value/ });
  await edit.click();
  await detail.getByLabel(/^Value/).fill('71');
  await detail.getByRole('button', { name: 'Save' }).click();
  await expect(entry).toContainText('71');
  await expect(edit).toBeFocused();
  await expect(jump).toHaveValue('2024-02-01');

  await entry.getByRole('button', { name: /^Delete the value/ }).click();
  await entry.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(rows).toHaveCount(28);
  await expect(history.getByRole('status')).toBeVisible();
  await expect(jump).toHaveValue('2024-02-01');
  await next.click();
  await expect(rows).toHaveCount(1);
  await history.getByRole('button', { name: 'Show fewer' }).click();
  await expect(rows).toHaveCount(5);
});
