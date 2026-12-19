import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';
import { importSession, waitForIntensity } from '../../support/training';

test.use({ storageState: { cookies: [], origins: [] } });

test('sessions show their workout profile, and the display settings follow the account', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  const start = new Date();
  start.setHours(12, 0, 0, 0);
  const planned = await request.post(`${API_URL}/event`, {
    headers,
    data: {
      type: 'TRAINING',
      name: 'Hill repeats',
      sport: 'RUNNING',
      description: '',
      goalDuration: 3000,
      goalDistance: 10000,
      startDate: start.toISOString(),
      endDate: new Date(start.getTime() + 3000_000).toISOString(),
      workout: {
        steps: [
          { stepType: 'WARMUP', durationType: 'TIME', durationValue: 900 },
          {
            stepType: 'REPEAT',
            durationType: 'OPEN',
            repeatBlock: {
              repetitions: 6,
              childSteps: [
                {
                  stepType: 'INTERVAL_ACTIVE',
                  durationType: 'TIME',
                  durationValue: 120,
                },
                {
                  stepType: 'INTERVAL_REST',
                  durationType: 'TIME',
                  durationValue: 120,
                },
              ],
            },
          },
          { stepType: 'COOLDOWN', durationType: 'TIME', durationValue: 600 },
        ],
      },
    },
  });
  expect(planned.status(), await planned.text()).toBe(201);

  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/calendar');
  const card = page.locator('.calendar-event', { hasText: 'Hill repeats' });
  await expect(card.locator('[data-workout-profile] polygon')).toHaveCount(14);
  await expect(card).toContainText('10 km');

  await page.getByRole('button', { name: 'Display' }).click();
  const settings = page.locator('[data-calendar-display-settings]');
  await settings.getByLabel('Distance').first().click();
  await expect(card).not.toContainText('10 km');
  await settings.getByRole('radio', { name: 'Compact' }).click();
  await expect(
    settings.getByRole('radio', { name: 'Compact' }),
  ).toHaveAttribute('aria-checked', 'true');

  // Saved with the account: still applied after a reload
  await expect
    .poll(async () => {
      const me = await (
        await request.get(`${API_URL}/user/me`, { headers })
      ).json();
      return me.calendarDisplay?.card?.distance;
    })
    .toBe(false);
  await page.reload();
  await expect(card).toBeVisible();
  await expect(card).not.toContainText('10 km');
  await expect(card.locator('[data-workout-profile]')).toBeVisible();
  expect(problems).toEqual([]);
});

test('the A:C ratio is off until chosen, then shows in the week, on each day and in the dashboard', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  const { athleteId } = (await (
    await request.get(`${API_URL}/athlete/me`, { headers })
  ).json()) as { athleteId: number };
  // A run yesterday gives the week a fitness and a fatigue to divide
  await importSession(request, athlete, {
    sport: 'RUNNING',
    daysAgo: 1,
    minutes: 45,
    speed: 3,
    heartrate: () => 150,
  });
  await waitForIntensity(request, athlete, athleteId, 45);

  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/calendar?view=week');
  const summary = page.locator('[data-week-summary]');
  // The week is not over, so its row also says "projected" before the value
  const weekRatio = /^A:C.*\d+\.\d{2}$/;
  const dayRatio = /A:C \d+\.\d{2}/;
  await expect(summary.locator('[data-week-form]')).toBeVisible();
  // Off by default: the figure is contested, so each person turns it on
  await expect(summary.locator('[data-week-ac-ratio]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Display' }).click();
  await page
    .locator('[data-calendar-display-settings]')
    .getByLabel('A:C')
    .click();
  await expect(summary.locator('[data-week-ac-ratio]')).toHaveText(weekRatio);
  await expect(
    page.locator('[data-day-wellness]', { hasText: dayRatio }).first(),
  ).toBeVisible();
  // The dashboard header above the calendar carries it as a tile
  await expect(
    page.locator('[data-slot="metric-tile"]', { hasText: 'A:C' }),
  ).toBeVisible();

  await expect
    .poll(async () => {
      const me = await (
        await request.get(`${API_URL}/user/me`, { headers })
      ).json();
      return me.calendarDisplay?.summary?.acRatio;
    })
    .toBe(true);
  expect(problems).toEqual([]);
});
