import { expect, test } from '@playwright/test';

import { importRecentRun } from '../../support/activities';
import { createAthlete, createCoachWithAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

test('compares an activity with another run picked by name', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const { eventId: a } = await importRecentRun(
    request,
    athlete,
    'RUNNING',
    1,
    30,
    'Tempo run',
  );
  const { eventId: b } = await importRecentRun(
    request,
    athlete,
    'RUNNING',
    5,
    40,
    'Séance piste',
  );
  await importRecentRun(request, athlete, 'RUNNING', 8, 20, 'Easy jog');
  await importRecentRun(request, athlete, 'CYCLING', 2, 60, 'Ride');
  await signIn(page, athlete);
  const problems = trackPageProblems(page);

  await page.goto(`/dashboard/activity/${a}`);
  await page.locator('[data-activity-compare]').click();
  const picker = page.getByRole('dialog', {
    name: 'Compare with another activity',
  });
  // The other runs, newest first: not this one, not the ride
  await expect(picker.locator('[data-compare-candidate]')).toHaveText([
    /Séance piste/,
    /Easy jog/,
  ]);

  await picker.getByRole('searchbox').fill('seance');
  await expect(picker.locator('[data-compare-candidate]')).toHaveText([
    /Séance piste/,
  ]);
  await picker.getByRole('searchbox').fill('tempo');
  await expect(picker.locator('[data-compare-empty]')).toBeVisible();
  await picker.getByRole('searchbox').fill('piste');
  await picker.locator(`[data-compare-candidate="${b}"]`).click();

  await expect(page).toHaveURL(`/dashboard/activity/${a}/compare/${b}`);
  const comparison = page.locator('[data-activity-compare-page]');
  await expect(
    comparison.locator('[data-compared-activity="a"]'),
  ).toContainText('Tempo run');
  await expect(
    comparison.locator('[data-compared-activity="b"]'),
  ).toContainText('Séance piste');
  // A is 10 minutes shorter than B: A minus B
  const movingTime = comparison.locator('[data-compare-stat="movingTime"]');
  await expect(movingTime.locator('[data-side="a"]')).toHaveText('30:00');
  await expect(movingTime.locator('[data-side="b"]')).toHaveText('40:00');
  await expect(movingTime.locator('[data-compare-difference]')).toHaveText(
    '−10:00',
  );
  await expect(
    comparison.locator(
      '[data-compare-stat="distance"] [data-compare-difference]',
    ),
  ).toHaveText(/^−/);

  await comparison.locator('[data-compare-swap]').click();
  await expect(page).toHaveURL(`/dashboard/activity/${b}/compare/${a}`);
  await expect(movingTime.locator('[data-compare-difference]')).toHaveText(
    '+10:00',
  );

  expect(problems).toEqual([]);
});

test("a coach compares two of their athlete's activities", async ({
  page,
  request,
}) => {
  const { coach, athlete } = await createCoachWithAthlete(request);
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
    3,
    35,
  );
  await signIn(page, coach);
  const problems = trackPageProblems(page);

  await page.goto(`/dashboard/activity/${a}`);
  await page.locator('[data-activity-compare]').click();
  await page.locator(`[data-compare-candidate="${b}"]`).click();

  await expect(page).toHaveURL(`/dashboard/activity/${a}/compare/${b}`);
  await expect(
    page.locator('[data-compare-stat="movingTime"] [data-compare-difference]'),
  ).toHaveText('−5:00');
  expect(problems).toEqual([]);
});

test('refuses to compare activities of different sports', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const { eventId: run } = await importRecentRun(
    request,
    athlete,
    'RUNNING',
    1,
    30,
  );
  const { eventId: ride } = await importRecentRun(
    request,
    athlete,
    'CYCLING',
    2,
    60,
  );
  await signIn(page, athlete);
  const problems = trackPageProblems(page);

  await page.goto(`/dashboard/activity/${run}/compare/${ride}`);
  await expect(page.locator('[data-activity-compare-problem]')).toHaveText(
    /same sport/,
  );
  await expect(page.locator('[data-activity-compare-table]')).toHaveCount(0);
  expect(problems).toEqual([]);
});
