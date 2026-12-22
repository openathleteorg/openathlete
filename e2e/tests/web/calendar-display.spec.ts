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
      objectives: ['ENDURANCE', 'CLIMBING'],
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
  const objectives = card.getByRole('group', { name: 'Session objectives' });
  await expect(objectives).toContainText('Endurance');

  await page.getByRole('button', { name: 'Display' }).click();
  const settings = page.locator('[data-calendar-display-settings]');
  await settings.getByLabel('Distance').first().click();
  await settings.getByLabel('Session objectives').click();
  await expect(objectives).toHaveCount(0);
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
      return {
        distance: me.calendarDisplay?.card?.distance,
        objectives: me.calendarDisplay?.card?.objectives,
      };
    })
    .toEqual({ distance: false, objectives: false });
  await page.reload();
  await expect(card).toBeVisible();
  await expect(card).not.toContainText('10 km');
  await expect(card.locator('[data-workout-profile]')).toBeVisible();
  await expect(objectives).toHaveCount(0);
  await page.getByRole('button', { name: 'Display' }).click();
  await settings.getByLabel('Session objectives').click();
  await expect(objectives).toContainText('Climbing');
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
  // The first run is older than six weeks, so the fitness has had time to
  // build up; the second gives the week its fatigue to divide
  for (const daysAgo of [50, 1]) {
    await importSession(request, athlete, {
      sport: 'RUNNING',
      daysAgo,
      minutes: 45,
      speed: 3,
      heartrate: () => 150,
    });
  }
  await waitForIntensity(request, athlete, athleteId, 90);

  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/calendar?view=week');
  const summary = page.locator('[data-week-summary]');
  const tile = page.locator('[data-slot="metric-tile"]', { hasText: 'A:C' });
  // The week is not over, so its row also says "projected" before the value
  const weekRatio = /^A:C.*\d+\.\d{2}$/;
  const dayRatio = /A:C \d+\.\d{2}/;
  await expect(summary.locator('[data-week-form]')).toBeVisible();
  // Off by default: the figure is contested, so each person turns it on,
  // the dashboard tile included
  await expect(summary.locator('[data-week-ac-ratio]')).toHaveCount(0);
  await expect(tile).toHaveCount(0);

  await page.getByRole('button', { name: 'Display' }).click();
  await page
    .locator('[data-calendar-display-settings]')
    .getByLabel('A:C')
    .click();
  await expect(summary.locator('[data-week-ac-ratio]')).toHaveText(weekRatio);
  await expect(
    page.locator('[data-day-wellness]', { hasText: dayRatio }).first(),
  ).toBeVisible();
  await expect(tile).toBeVisible();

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

test('the A:C ratio stays hidden while the fitness has under six weeks of history', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  const { athleteId } = (await (
    await request.get(`${API_URL}/athlete/me`, { headers })
  ).json()) as { athleteId: number };
  await importSession(request, athlete, {
    sport: 'RUNNING',
    daysAgo: 1,
    minutes: 45,
    speed: 3,
    heartrate: () => 150,
  });
  await waitForIntensity(request, athlete, athleteId, 45);

  await signIn(page, athlete);
  await page.goto('/dashboard/calendar?view=week');
  const summary = page.locator('[data-week-summary]');
  await page.getByRole('button', { name: 'Display' }).click();
  await page
    .locator('[data-calendar-display-settings]')
    .getByLabel('A:C')
    .click();
  // The form is there, so the page has loaded the load figures
  await expect(summary.locator('[data-week-form]')).toBeVisible();
  await expect(summary.locator('[data-week-ac-ratio]')).toHaveCount(0);
  await expect(
    page.locator('[data-slot="metric-tile"]', { hasText: 'A:C' }),
  ).toHaveCount(0);
});
