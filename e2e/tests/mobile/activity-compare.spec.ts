import { expect, test } from '@playwright/test';

import { importRecentRun } from '../../support/activities';
import { createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

test('two activities are compared on a phone', async ({ page, request }) => {
  const athlete = await createAthlete(request);
  const { eventId: a } = await importRecentRun(
    request,
    athlete,
    'RUNNING',
    1,
    30,
  );
  const { eventId: b } = await importRecentRun(
    request,
    athlete,
    'RUNNING',
    4,
    45,
  );
  await signIn(page, athlete);
  const problems = trackPageProblems(page);

  await page.goto(`/dashboard/activity/${a}`);
  await page.locator('[data-activity-compare]').click();
  await page.locator(`[data-compare-candidate="${b}"]`).click();

  await expect(page).toHaveURL(`/dashboard/activity/${a}/compare/${b}`);
  await expect(
    page.locator('[data-compare-stat="movingTime"] [data-compare-difference]'),
  ).toHaveText('−15:00');
  await page.waitForLoadState('networkidle');
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflows).toBe(false);

  // Another B, from the comparison itself
  await page.locator('[data-compare-change]').click();
  await expect(page.locator('[data-compare-picker]')).toBeVisible();
  await expect(page.locator(`[data-compare-candidate="${b}"]`)).toBeVisible();

  expect(problems).toEqual([]);
});
