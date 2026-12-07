import { expect, test } from '@playwright/test';

import { importRecentRun } from '../../support/activities';
import { createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

test('an activity page fits a phone', async ({ page, request }) => {
  const athlete = await createAthlete(request);
  const { eventId } = await importRecentRun(request, athlete, 'RUNNING', 1, 30);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);

  await page.goto(`/dashboard/activity/${eventId}`);
  const activity = page.locator('[data-activity-page]');
  await expect(
    activity.locator('[data-activity-stat="distance"]'),
  ).toBeVisible();
  await page.waitForLoadState('networkidle');

  // Jump links take a phone straight to a section
  await page
    .locator('[data-activity-sections]')
    .getByRole('button', { name: 'Charts' })
    .click();
  await expect(page.locator('[data-activity-streams-chart]')).toBeInViewport();

  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflows).toBe(false);
  expect(problems).toEqual([]);
});

test('an activity is edited from its page on a phone', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const { eventId } = await importRecentRun(request, athlete, 'RUNNING', 1, 30);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);

  // A phone opens an activity as a page, without the calendar's details
  // dialog and its Edit button
  await page.goto(`/dashboard/activity/${eventId}`);
  await page.locator('[data-activity-edit]').click();
  const form = page.getByRole('dialog', { name: 'Edit the activity' });
  await form.locator('input[name="name"]').fill('Evening loop');
  await form.getByRole('button', { name: 'Save' }).click();

  await expect(form).toBeHidden();
  await expect(page).toHaveTitle('Evening loop');
  expect(problems).toEqual([]);
});
