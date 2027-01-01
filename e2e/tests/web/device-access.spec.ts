import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

test('a phone with access is listed in the settings, then removed', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);

  // Nothing to show until the app lets a device in
  await page.goto('/dashboard/settings?tab=connectors');
  await expect(
    page.getByRole('heading', { name: 'iCalendar Feed' }),
  ).toBeVisible();
  const devices = page.locator('[data-device-access]');
  await expect(devices).toHaveCount(0);

  const created = await request.post(`${API_URL}/device-access`, {
    headers,
    data: { deviceId: randomUUID(), name: "Ana's iPhone" },
  });
  expect(created.status()).toBe(201);
  const { token } = await created.json();
  const send = () =>
    request.post(`${API_URL}/metric/apple-health`, {
      headers: apiHeaders(undefined, token),
      data: {
        metrics: [{ type: 'DAILY_STEPS', date: '2026-05-03', value: 8000 }],
      },
    });

  await page.reload();
  const row = devices.getByRole('listitem');
  await expect(row).toContainText("Ana's iPhone");
  await expect(row).toContainText('Sends Apple Health data');
  await expect(row).toContainText('Never used');
  expect((await send()).status()).toBe(201);

  await row.getByRole('button', { name: "Remove Ana's iPhone" }).click();
  // Phones often share a name: the dialog says which one it is
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Connected on');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('Access removed')).toBeVisible();
  await expect(devices).toHaveCount(0);
  expect((await send()).status()).toBe(401);
  expect(problems).toEqual([]);
});
