import { type Page, expect, test } from '@playwright/test';

import { importRecentRun } from '../../support/activities';
import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';

test.use({ storageState: { cookies: [], origins: [] } });

/** A round of about 10 km around a point in Dresden, half of it a path */
const loop = (scale: number) => {
  const points = Array.from({ length: 61 }, (_, i) => {
    const angle = (i / 60) * 2 * Math.PI;
    return [
      51.05 + 0.0143 * scale * Math.sin(angle),
      13.73 + 0.0227 * scale * (Math.cos(angle) - 1),
      Number((120 + 30 * Math.sin(angle * 2)).toFixed(1)),
    ];
  });
  return {
    points,
    distance: Math.round(10_000 * scale),
    ascent: 60,
    descent: 60,
    grade: 4.2,
    surfaces: [
      { group: 'paved', share: 50 },
      { group: 'nature', share: 50 },
    ],
    segments: [
      [0, 30, 'paved'],
      [30, 60, 'nature'],
    ],
    waypoints: [0, 60],
    preferredShare: null,
    mismatches: [],
  };
};

/** openrouteservice is played: no account, no outside request */
async function playService(page: Page, state = 'connected') {
  await page.route('**/routing-service', (route) =>
    route.fulfill({
      json: { state, keyHint: null, quotas: [], checkedAt: null },
    }),
  );
  await page.route('**/tile.openstreetmap.org/**', (route) => route.abort());
  await page.route('**/route-plan/snap', (route) =>
    route.fulfill({
      json: {
        point: route.request().postDataJSON().point,
        distance: 0,
        radius: 300,
      },
    }),
  );
  await page.route('**/route-plan/places?*', (route) =>
    route.fulfill({
      json: [{ label: 'Altmarkt, Dresden', point: [51.05, 13.73] }],
    }),
  );
  const asked: {
    points: number[][];
    distance?: number;
    minAscent?: number;
    terrain?: string;
    trail?: boolean;
    kept?: ({ points: number[][] } | null)[];
  }[] = [];
  await page.route('**/route-plan', (route) => {
    const body = route.request().postDataJSON();
    asked.push(body);
    if (body.kept) {
      const legs: number[][][] = body.kept.map(
        (leg: { points: number[][] } | null, i: number) =>
          leg?.points ?? [
            [...body.points[i], 120],
            [...body.points[i + 1], 120],
          ],
      );
      const points = legs.flat();
      let end = 0;
      const waypoints = [0, ...legs.map((leg) => (end += leg.length) - 1)];
      const segments = [[0, points.length - 1, 'unknown']];
      return route.fulfill({
        json: {
          routes: [{ ...loop(1), points, waypoints, segments, surfaces: [] }],
          compared: 1,
          nextSeed: 0,
        },
      });
    }
    const through = body.points.length > 1;
    return route.fulfill({
      json: {
        routes: through ? [loop(1.05)] : [loop(1), loop(0.95), loop(1.1)],
        compared: through ? 1 : 3,
        nextSeed: 3,
      },
    });
  });
  return asked;
}

test('an athlete plans a loop, changes it on the map and saves it', async ({
  page,
  request,
}) => {
  const asked = await playService(page);
  await signIn(page, await createAthlete(request));
  await page.goto('/dashboard/routes');
  await page.getByRole('link', { name: 'Plan on the map' }).click();

  await page.getByRole('button', { name: 'Suggest loops' }).click();
  await expect(page.getByRole('alert')).toContainText('no place yet');
  await page.getByLabel('Start', { exact: true }).fill('Altmarkt');
  await page.getByLabel('Start', { exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Altmarkt, Dresden' }).click();
  await page.getByRole('button', { name: 'Suggest loops' }).click();

  const result = page.locator('[data-route-plan]');
  await expect(
    result.getByRole('group', { name: 'Suggestions' }).getByRole('button'),
  ).toHaveCount(3);
  expect(asked[0].points).toEqual([[51.05, 13.73]]);

  // The route starts under the start's marker: click the far side of it
  const map = page.locator('.leaflet-container');
  const line = await map.locator('path.stroke-chart-5').boundingBox();
  if (!line) throw new Error('No route on the map');
  await page.mouse.click(line.x + 3, line.y + 6);
  await expect(page.locator('[data-planner-note]')).toContainText(
    'now made of waypoints',
  );
  const save = result.getByRole('button', { name: 'Save route' });
  await expect(save).toBeDisabled();

  await page.getByRole('button', { name: 'Calculate route' }).click();
  await expect(save).toBeEnabled();
  const { points } = asked[1];
  expect(points.length).toBeGreaterThan(3);
  expect(points.at(-1)).toEqual(points[0]);

  await save.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Round the park');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(/\/dashboard\/routes$/);
  await expect(page.getByText('Round the park')).toBeVisible();
});

test('waits out the limit of a minute, and says what it cost', async ({
  page,
  request,
}) => {
  await playService(page);
  await signIn(page, await createAthlete(request));
  await page.goto('/dashboard/routes/plan');
  await page.getByLabel('Start', { exact: true }).fill('Altmarkt');
  await page.getByLabel('Start', { exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Altmarkt, Dresden' }).click();

  await page.route(
    '**/route-plan',
    (route) =>
      route.fulfill({
        status: 429,
        json: { statusCode: 429, message: 'ROUTING_TOO_FAST', retryAfter: 3 },
      }),
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Suggest loops' }).click();
  await expect(page.getByRole('button', { name: /^Go on in/ })).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('Too many requests');
  await expect(
    page.getByRole('button', { name: 'Suggest loops' }),
  ).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.route(
    '**/route-plan',
    (route) =>
      route.fulfill({
        json: {
          routes: [loop(1)],
          compared: 1,
          limited: { asked: 3, by: { per: 'day' } },
          nextSeed: 3,
        },
      }),
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Suggest loops' }).click();
  await expect(page.locator('[data-plan-limited]')).toContainText(
    'Only 1 of 3 loops',
  );
});

test('clicks set the start and finish of a way from A to B', async ({
  page,
  request,
}) => {
  const asked = await playService(page);
  await signIn(page, await createAthlete(request));
  await page.goto('/dashboard/routes/plan');
  await page.getByText('From A to B').click();
  const map = page.locator('.leaflet-container');
  await map.click({ position: { x: 200, y: 200 } });
  await expect(map.getByTitle('Start')).toBeVisible();
  await map.click({ position: { x: 350, y: 300 } });
  await expect(map.getByTitle('Finish')).toBeVisible();
  await page.getByRole('button', { name: 'Calculate route' }).click();
  await expect(page.locator('[data-route-plan]')).toBeVisible();
  expect(asked[0].points).toHaveLength(2);
  expect(asked[0].distance).toBeUndefined();
});

test('without a key the planner says where to add one', async ({
  page,
  request,
}) => {
  await playService(page, 'disconnected');
  await signIn(page, await createAthlete(request));
  await page.goto('/dashboard/routes/plan');
  await page.getByRole('link', { name: 'Add a key' }).click();
  await expect(page).toHaveURL(/tab=connectors/);
});

test('on a phone the planner points to a computer', async ({
  page,
  request,
}) => {
  await playService(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, await createAthlete(request));
  for (const path of ['/dashboard/routes', '/dashboard/routes/plan']) {
    await page.goto(path);
    await expect(page.getByText('on a computer or tablet')).toBeVisible();
    await expect(page.locator('.leaflet-container')).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
});

/** The start, the loops and a name, in the planner opened from a session */
async function planLoop(page: Page) {
  const planner = page.getByRole('dialog', { name: 'Plan a route' });
  await planner.getByLabel('Start', { exact: true }).fill('Altmarkt');
  await planner.getByLabel('Start', { exact: true }).press('Enter');
  await planner.getByRole('button', { name: 'Altmarkt, Dresden' }).click();
  await planner.getByRole('button', { name: 'Suggest loops' }).click();
  await planner.getByRole('button', { name: 'Use for this session' }).click();
  await page
    .getByRole('dialog', { name: 'Save route' })
    .getByRole('button', { name: 'Save' })
    .click();
  await expect(planner).toBeHidden();
}

test('a route is planned from the time and text of a session', async ({
  page,
  request,
}) => {
  const asked = await playService(page);
  const athlete = await createAthlete(request);
  // 3 m/s, all of them
  for (const day of [3, 5, 7])
    await importRecentRun(request, athlete, 'RUNNING', day, 30, `Run ${day}`);
  const start = new Date();
  start.setUTCHours(17, 0, 0, 0);
  const created = await request.post(`${API_URL}/event`, {
    headers: apiHeaders(undefined, athlete.accessToken),
    data: {
      type: 'TRAINING',
      name: 'Hour in the hills',
      description: 'Easy, on trails, 200 m of climbing',
      sport: 'RUNNING',
      goalDuration: 3600,
      startDate: start.toISOString(),
      endDate: new Date(start.getTime() + 3600_000).toISOString(),
    },
  });
  expect(created.status(), await created.text()).toBe(201);

  await signIn(page, athlete);
  await page.goto('/dashboard/calendar?view=week');
  await page.getByText('Hour in the hills').first().click();
  const card = page.locator('[data-training-route]');
  await card.getByRole('button', { name: 'Plan on the map' }).click();
  const summary = page.locator('[data-session-summary]');
  await expect(summary).toContainText('about 10.8 km for 1h');
  await expect(summary).toContainText('recent runs');
  await expect(summary).toContainText('160–240');
  await expect(summary).toContainText('trails');
  await expect(page.getByLabel('Distance (km)')).toHaveValue('10.8');
  // A stray key does not throw the plan away
  await page.keyboard.press('Escape');
  await planLoop(page);
  expect(asked[0]).toMatchObject({
    distance: 10_800,
    minAscent: 160,
    trail: true,
  });
  await expect(card).toContainText('Hour in the hills');
  await expect(card.locator('.leaflet-container')).toBeVisible();

  // Changed on the map: only what is around the new point is planned again
  await card.getByRole('button', { name: 'Edit on the map' }).click();
  const editor = page.getByRole('dialog', { name: 'Edit route' });
  const save = editor.getByRole('button', { name: 'Save as a new route' });
  await expect(save).toBeDisabled();
  expect(asked[1].kept).toHaveLength(1);
  const map = editor.locator('.leaflet-container');
  const box = await map.locator('path').first().boundingBox();
  if (!box) throw new Error('No route on the map');
  await page.mouse.click(box.x + 60, box.y + box.height / 2);
  await expect(map.getByTitle('Waypoint 2')).toBeVisible();
  await expect(save).toBeDisabled();
  await editor.getByRole('button', { name: 'Calculate route' }).click();
  await expect(save).toBeEnabled();
  expect(asked[2].kept?.map((leg) => leg !== null)).toEqual([
    true,
    false,
    false,
    true,
  ]);
  await save.click();
  const name = page.getByRole('dialog', { name: 'Save route' });
  await expect(name.getByLabel('Name')).toHaveValue(
    'Hour in the hills (changed)',
  );
  await name.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();
  await expect(card).toContainText('Hour in the hills (changed)');

  // Kept with the session, and among the user's own routes beside the original
  await page.goto('/dashboard/routes');
  await expect(page.locator('[data-coach-route]')).toHaveCount(2);
});

test('a route is planned before its session is saved', async ({
  page,
  request,
}) => {
  await playService(page);
  await signIn(page, await createAthlete(request));
  await page.goto('/dashboard/calendar');
  const day = page.locator('[data-calendar-day]').nth(9);
  await day.hover();
  await day.locator('[data-calendar-day-plan]').click();
  await page.getByRole('menuitem', { name: 'Plan a session' }).click();
  const form = page.locator('[data-session-composer]');
  await form.locator('[data-session-name]').fill('Flat hour');
  await form.locator('[data-sport-chip="RUNNING"]').click();
  const field = form.locator('[data-route-field]');
  await field.getByRole('button', { name: 'Plan on the map' }).click();
  await expect(page.locator('[data-session-summary]')).toContainText('Flat');
  await planLoop(page);

  // Naming the route has not submitted the session around it
  await expect(form).toBeVisible();
  await expect(field).toContainText('Flat hour');
  const saved = page.waitForResponse(
    (res) => res.request().method() === 'PUT' && res.url().endsWith('/route'),
  );
  await form.locator('[data-event-submit]').click();
  expect((await saved).status()).toBe(200);
  await expect(form).toBeHidden();
});
