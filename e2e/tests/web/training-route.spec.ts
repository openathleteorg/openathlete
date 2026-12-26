import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

import { importRecentRun } from '../../support/activities';
import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';

test.use({ storageState: { cookies: [], origins: [] } });

test('plans a run on the route of an earlier one', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await importRecentRun(request, athlete, 'RUNNING', 9, 30, 'River loop');
  await importRecentRun(request, athlete, 'RUNNING', 8, 60, 'Long way');
  await importRecentRun(request, athlete, 'CYCLING', 7, 60, 'Ride');

  const start = new Date();
  start.setUTCHours(17, 0, 0, 0);
  const created = await request.post(`${API_URL}/event`, {
    headers: apiHeaders(undefined, athlete.accessToken),
    data: {
      type: 'TRAINING',
      name: 'Easy run',
      description: '',
      sport: 'RUNNING',
      startDate: start.toISOString(),
      endDate: new Date(start.getTime() + 3600_000).toISOString(),
    },
  });
  expect(created.status(), await created.text()).toBe(201);

  await signIn(page, athlete);
  await page.goto('/dashboard/calendar?view=week');
  await page.getByText('Easy run').first().click();
  const card = page.locator('[data-training-route]');
  await card.getByRole('button', { name: 'Choose from earlier runs' }).click();

  const picker = page.getByRole('dialog', { name: 'Choose from earlier runs' });
  const runs = picker.locator('[data-route-candidate]');
  await expect(runs).toHaveText([/Long way/, /River loop/]);
  // 30 minutes at 3 m/s: 5.4 km
  await picker.getByLabel(/^Distance.*Max$/).fill('6');
  await expect(runs).toHaveText([/River loop/]);
  await runs.first().click();
  await page.getByRole('button', { name: 'Use this route' }).click();

  await expect(card).toContainText('From “River loop”');
  await expect(card.locator('.leaflet-container')).toBeVisible();

  const download = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Download GPX track' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/River-loop\.gpx$/);
  expect(await readFile(await file.path(), 'utf8')).toContain('<trkpt ');

  // Kept on the server, and gone once removed
  await page.goto('/dashboard/calendar?view=week');
  await page.getByText('Easy run').first().click();
  await expect(card).toContainText('River loop');
  await card.getByRole('button', { name: 'Remove' }).click();
  await expect(
    card.getByRole('button', { name: 'Choose from earlier runs' }),
  ).toBeVisible();
});
