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
  await page.getByRole('button', { name: 'Page actions' }).click();
  await page.getByRole('menuitem', { name: 'Compare' }).click();
  await page.locator(`[data-compare-candidate="${b}"]`).click();

  await expect(page).toHaveURL(`/dashboard/activity/${a}/compare/${b}`);
  await expect(
    page.locator('[data-compare-stat="movingTime"] [data-compare-difference]'),
  ).toHaveText('−15:00');
  const chart = page.locator('[data-activity-compare-chart]');
  await expect(chart.locator('[data-compare-track="speed"]')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflows).toBe(false);

  // A finger on the charts reads both at the same point, and the cursor
  // stays once it lifts
  const plot = chart.locator('[data-chart-plot]');
  await plot.scrollIntoViewIfNeeded();
  const box = (await plot.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width * 0.25, box.y + 30);
  await expect(chart.locator('[data-compare-cursor]')).toHaveText(/km$/);
  const pace = chart.locator('[data-compare-track="speed"]');
  await expect(pace.locator('[data-cursor-value="a"]')).toHaveText(
    /\d+:\d\d min\/km$/,
  );
  await expect(pace.locator('[data-cursor-value="b"]')).toHaveText(
    /\d+:\d\d min\/km$/,
  );
  // Past where A ended: 7.3 of B's 8.1 km
  await page.touchscreen.tap(box.x + box.width * 0.9, box.y + 30);
  await expect(pace.locator('[data-cursor-value="a"]')).toHaveText(/–$/);

  // Another B, from the comparison itself
  await page.locator('[data-compare-change]').click();
  await expect(page.locator('[data-compare-picker]')).toBeVisible();
  await expect(page.locator(`[data-compare-candidate="${b}"]`)).toBeVisible();

  expect(problems).toEqual([]);
});
