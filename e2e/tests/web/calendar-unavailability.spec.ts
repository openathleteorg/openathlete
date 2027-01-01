import {
  type APIRequestContext,
  type Page,
  expect,
  test,
} from '@playwright/test';

import { type TestAthlete, apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

const DAY = 24 * 3600 * 1000;

const dayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

async function plan(
  request: APIRequestContext,
  athlete: TestAthlete,
  name: string,
  day: Date,
  sport = 'RUNNING',
) {
  const start = new Date(day);
  start.setHours(12, 0, 0, 0);
  const response = await request.post(`${API_URL}/event`, {
    headers: apiHeaders(undefined, athlete.accessToken),
    data: {
      type: 'TRAINING',
      name,
      sport,
      description: '',
      goalDuration: 3600,
      startDate: start.toISOString(),
      endDate: new Date(start.getTime() + 3600_000).toISOString(),
    },
  });
  expect(response.status(), await response.text()).toBe(201);
}

/** Monday of the week after this one, in the browser's time zone */
function nextMonday() {
  const now = new Date(
    new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }),
  );
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7) + 7);
  monday.setHours(0, 0, 0, 0);
  return monday;
}

/** Drags from one day to another of the week view, to create a period */
async function dragAcross(page: Page, first: Date, last: Date) {
  await page.waitForLoadState('networkidle');
  const from = (await page
    .locator(`[data-calendar-day="${dayKey(first)}"]`)
    .boundingBox())!;
  const to = (await page
    .locator(`[data-calendar-day="${dayKey(last)}"]`)
    .boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height - 12);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height - 12, {
    steps: 8,
  });
  await page.mouse.up();
}

test('a trip moves the sessions it covers after it', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const monday = nextMonday();
  const tuesday = new Date(monday.getTime() + DAY);
  const wednesday = new Date(monday.getTime() + 2 * DAY);
  await plan(request, athlete, 'Before the trip', monday);
  await plan(request, athlete, 'Trip intervals', tuesday);

  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/calendar?view=week');
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(
    page.locator('.calendar-event', { hasText: 'Trip intervals' }),
  ).toBeVisible();

  await dragAcross(page, tuesday, wednesday);

  const form = page.getByRole('dialog');
  await form.getByRole('radio', { name: 'Travel' }).click();
  await expect(form.getByLabel('Cycle Name')).toHaveValue('Travel');
  await form.getByRole('button', { name: 'Create' }).click();

  // The sessions of the trip are listed, with where they would go
  const review = page.locator('[data-unavailable-review]');
  await expect(review).toContainText('Trip intervals');
  await expect(review).not.toContainText('Before the trip');
  await review
    .getByRole('radio', { name: /Move them after the period/ })
    .click();
  await review.locator('[data-unavailable-apply]').click();

  await expect(page.getByText('Items moved: 1')).toBeVisible();
  // Two days later: Thursday, the day after the trip
  const thursday = new Date(monday.getTime() + 3 * DAY);
  await expect(
    page
      .locator(`[data-calendar-day="${dayKey(thursday)}"]`)
      .locator('.calendar-event', { hasText: 'Trip intervals' }),
  ).toBeVisible();
  expect(problems).toEqual([]);
});

test('a trip that leaves running possible asks about the other sports only', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const monday = nextMonday();
  const tuesday = new Date(monday.getTime() + DAY);
  const wednesday = new Date(monday.getTime() + 2 * DAY);
  await plan(request, athlete, 'Hotel run', tuesday);
  await plan(request, athlete, 'Long ride', wednesday, 'CYCLING');

  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/calendar?view=week');
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(
    page.locator('.calendar-event', { hasText: 'Long ride' }),
  ).toBeVisible();
  await dragAcross(page, tuesday, wednesday);

  const form = page.getByRole('dialog');
  await form.getByRole('radio', { name: 'Travel' }).click();
  await form.getByRole('radio', { name: 'Only these sports' }).click();
  await form.getByRole('button', { name: 'Create' }).click();
  await expect(form).toContainText('Choose at least one sport');

  await form.locator('[data-period-sports]').getByRole('combobox').click();
  await page.getByRole('option', { name: 'Running', exact: true }).click();
  await page.keyboard.press('Escape');
  await form.getByRole('button', { name: 'Create' }).click();

  const review = page.locator('[data-unavailable-review]');
  await expect(review).toContainText('Long ride');
  await expect(review).not.toContainText('Hotel run');
  await review.getByRole('radio', { name: /keep/i }).click();
  await review.getByRole('button').last().click();
  await expect(review).toHaveCount(0);
  // Its bar shows the sports still possible, on its last day
  await expect(
    page
      .locator(`[data-calendar-day="${dayKey(wednesday)}"]`)
      .locator('[data-period-sport-icons]'),
  ).toHaveAttribute('aria-label', 'Still possible: Running');
  expect(problems).toEqual([]);
});

test('planning a sport the period leaves out says so', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const monday = nextMonday();
  const wednesday = new Date(monday.getTime() + 2 * DAY);
  // From noon: still Wednesday in the browser's time zone
  const start = new Date(wednesday);
  start.setHours(12, 0, 0, 0);
  const end = new Date(wednesday);
  end.setHours(23, 59, 59, 999);
  const created = await request.post(`${API_URL}/cycle`, {
    headers: apiHeaders(undefined, athlete.accessToken),
    data: {
      name: 'Hotel week',
      description: '',
      kind: 'TRAVEL',
      allowedSports: ['RUNNING'],
      startDate: start.toISOString(),
      endDate: end.toISOString(),
    },
  });
  expect(created.ok()).toBeTruthy();
  await plan(request, athlete, 'Long ride', monday, 'CYCLING');

  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/calendar?view=week');
  await page.getByRole('button', { name: 'Next week' }).click();
  const ride = page.locator('.calendar-event', { hasText: 'Long ride' });
  await expect(ride).toBeVisible();
  await page.waitForLoadState('networkidle');

  // In the form, as the sport changes; saving stays possible
  const day = page.locator(`[data-calendar-day="${dayKey(wednesday)}"]`);
  await day.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Plan a session' }).click();
  const form = page.getByRole('dialog');
  const notice = form.locator('[data-period-notice]');
  await form.locator('[data-sport-chip="CYCLING"]').click();
  await expect(notice).toContainText('Hotel week');
  await expect(notice).toContainText('Still possible: Running');
  await form.locator('[data-sport-chip="RUNNING"]').click();
  await expect(notice).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);

  // After a drag, which has no form
  const from = (await ride.boundingBox())!;
  const to = (await day.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 12,
  });
  await page.mouse.up();
  await expect(
    page.getByText('Not possible during “Hotel week”: Cycling'),
  ).toBeVisible();
  await expect(day.getByText('Long ride')).toBeVisible();
  expect(problems).toEqual([]);
});
