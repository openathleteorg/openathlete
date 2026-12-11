import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { importRecentRun } from '../../support/activities';
import {
  apiHeaders,
  createAthlete,
  createCoachWithAthlete,
} from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

// A synthetic 10-minute run of 1.5 km with heart rate and altitude
const GPX = readFileSync(
  path.join(import.meta.dirname, '../../fixtures/synthetic-run.gpx'),
);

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

test('overlays the streams of both activities under one cursor', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const imported = await request.post(`${API_URL}/activity-import/gpx`, {
    headers: apiHeaders(undefined, athlete.accessToken),
    multipart: {
      file: { name: 'run.gpx', mimeType: 'application/gpx+xml', buffer: GPX },
      name: 'Hilly run',
      sport: 'RUNNING',
    },
  });
  expect(imported.status(), await imported.text()).toBe(201);
  const { eventId: a } = (await imported.json()) as { eventId: number };
  // 5.4 km in 30 minutes, without heart rate
  const { eventId: b } = await importRecentRun(
    request,
    athlete,
    'RUNNING',
    1,
    30,
  );
  await signIn(page, athlete);
  const problems = trackPageProblems(page);

  await page.goto(`/dashboard/activity/${a}/compare/${b}`);
  const chart = page.locator('[data-activity-compare-chart]');
  await expect(chart).toHaveAttribute('data-axis', 'distance');
  await expect(
    chart.getByRole('button', { name: 'Distance', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  // Heart rate is A's alone, and says so
  const heartrate = chart.locator('[data-compare-track="heartrate"]');
  await expect(heartrate.locator('[data-track-missing="b"]')).toHaveText(
    'Not recorded in B',
  );
  const pace = chart.locator('[data-compare-track="speed"]');
  await expect(pace).toBeVisible();

  // 10% of 5.4 km: both ran past it, each reads its own pace there
  const plot = chart.locator('[data-chart-plot]');
  await plot.scrollIntoViewIfNeeded();
  const box = (await plot.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.1, box.y + 30);
  await expect(chart.locator('[data-compare-cursor]')).toHaveText(
    /^0\.5\d km$/,
  );
  await expect(pace.locator('[data-cursor-value="a"]')).toHaveText(
    /\d+:\d\d min\/km$/,
  );
  await expect(pace.locator('[data-cursor-value="b"]')).toHaveText(
    /\d+:\d\d min\/km$/,
  );
  await expect(heartrate.locator('[data-cursor-value="a"]')).toHaveText(
    /\d+ bpm/,
  );
  await expect(heartrate.locator('[data-cursor-value="b"]')).toHaveText(/–$/);

  // Halfway, A ended 1.5 km in: only B reads
  await page.mouse.move(box.x + box.width * 0.5, box.y + 30);
  await expect(pace.locator('[data-cursor-value="a"]')).toHaveText(/–$/);
  await expect(pace.locator('[data-cursor-value="b"]')).toHaveText(
    /\d+:\d\d min\/km$/,
  );

  // By time, the cursor starts over
  await chart.getByRole('button', { name: 'Time', exact: true }).click();
  await expect(chart).toHaveAttribute('data-axis', 'time');
  await expect(chart.locator('[data-compare-cursor]')).toHaveText(
    /Move along the charts/,
  );
  // 22% of 30 minutes: 6:36
  const timeBox = (await plot.boundingBox())!;
  await page.mouse.move(timeBox.x + timeBox.width * 0.22, timeBox.y + 30);
  await expect(chart.locator('[data-compare-cursor]')).toHaveText(/^6:3\d$/);
  await expect(pace.locator('[data-cursor-value="a"]')).toHaveText(
    /\d+:\d\d min\/km$/,
  );

  expect(problems).toEqual([]);
});
