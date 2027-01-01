import { expect, test } from '@playwright/test';

import {
  apiHeaders,
  createAthlete,
  createCoachWithAthlete,
} from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';

test.use({ storageState: { cookies: [], origins: [] } });

test('an athlete turns the tracking on, logs a day and finds it in the calendar', async ({
  page,
  request,
}) => {
  await signIn(page, await createAthlete(request));

  // Off by default: the calendar says nothing about it
  await page.goto('/dashboard/calendar?view=month');
  await expect(page.locator('[data-calendar-day]').first()).toBeVisible();
  await expect(page.locator('[data-menstrual-day]')).toHaveCount(0);

  await page.goto('/dashboard/settings?tab=profile');
  const card = page.locator('[data-menstrual-settings]');
  await card.getByRole('switch').click();
  await card.getByRole('button', { name: 'Log', exact: true }).click();

  const dialog = page.locator('[data-menstrual-dialog]');
  await dialog.getByRole('button', { name: 'Started on this day' }).click();
  await expect(dialog.locator('[data-menstrual-summary]')).toContainText(
    'Cycle day 1',
  );
  await dialog.getByRole('button', { name: 'Medium', exact: true }).click();
  await dialog
    .getByRole('group', { name: 'Cramps' })
    .getByRole('button', { name: 'Mild' })
    .click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await page.goto('/dashboard/calendar?view=month');
  await page.getByRole('button', { name: 'Cycle day 1, menstruation' }).click();
  await expect(
    dialog
      .getByRole('group', { name: 'Cramps' })
      .getByRole('button', { name: 'Mild' }),
  ).toHaveAttribute('aria-pressed', 'true');

  // Turned off, it is gone from the calendar but still there to delete
  await page.goto('/dashboard/settings?tab=profile');
  await card.getByRole('switch').click();
  await expect(card.getByRole('switch')).not.toBeChecked();
  await expect(
    card.getByRole('button', { name: 'Delete cycle data' }),
  ).toBeVisible();
  await page.goto('/dashboard/calendar?view=month');
  await expect(page.locator('[data-calendar-day]').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[data-menstrual-day]')).toHaveCount(0);
});

test('turning it on again names the coaches who get access back', async ({
  page,
  request,
}) => {
  const { coach, athlete } = await createCoachWithAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  const { userId } = (await (
    await request.get(`${API_URL}/user/me`, {
      headers: apiHeaders(undefined, coach.accessToken),
    })
  ).json()) as { userId: number };
  const settings = `${API_URL}/menstrual-cycle/settings`;
  await request.patch(settings, { headers, data: { enabled: true } });
  const share = await request.put(
    `${API_URL}/menstrual-cycle/shares/${userId}`,
    { headers },
  );
  expect(share.ok(), await share.text()).toBe(true);
  await request.patch(settings, { headers, data: { enabled: false } });

  await signIn(page, athlete);
  await page.goto('/dashboard/settings?tab=profile');
  const toggle = page.locator('[data-menstrual-settings]').getByRole('switch');
  await toggle.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Test Coach');
  await dialog
    .getByRole('button', { name: 'Stop sharing with Test Coach' })
    .click();
  await expect(dialog).not.toContainText('Test Coach');
  await dialog.getByRole('button', { name: 'Turn on' }).click();
  await expect(toggle).toBeChecked();
  const shares = await request.get(`${API_URL}/menstrual-cycle/shares`, {
    headers,
  });
  expect(await shares.json()).toEqual([]);
});
