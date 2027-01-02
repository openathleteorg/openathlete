import {
  type APIRequestContext,
  type Page,
  expect,
  test,
} from '@playwright/test';
import { readFile } from 'node:fs/promises';

import { importRecentRun } from '../../support/activities';
import {
  type TestAthlete,
  apiHeaders,
  createAthlete,
  createCoachWithAthlete,
} from '../../support/api';
import { pageAs, signIn } from '../../support/browser';
import { API_URL } from '../../support/env';

test.use({ storageState: { cookies: [], origins: [] } });

async function planRun(
  request: APIRequestContext,
  user: TestAthlete,
  athleteId?: number,
) {
  const start = new Date();
  start.setUTCHours(17, 0, 0, 0);
  const created = await request.post(`${API_URL}/event`, {
    headers: apiHeaders(undefined, user.accessToken),
    data: {
      type: 'TRAINING',
      athleteId,
      name: 'Easy run',
      description: '',
      sport: 'RUNNING',
      startDate: start.toISOString(),
      endDate: new Date(start.getTime() + 3600_000).toISOString(),
    },
  });
  expect(created.status(), await created.text()).toBe(201);
}

test('plans a run on the route of an earlier one', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await importRecentRun(request, athlete, 'RUNNING', 9, 30, 'River loop');
  await importRecentRun(request, athlete, 'RUNNING', 8, 60, 'Long way');
  await importRecentRun(request, athlete, 'CYCLING', 7, 60, 'Ride');

  await planRun(request, athlete);

  await signIn(page, athlete);
  await page.goto('/dashboard/calendar?view=week');
  await page.getByText('Easy run').first().click();
  const card = page.locator('[data-training-route]');
  await card.getByRole('button', { name: 'Choose a route' }).click();

  const picker = page.getByRole('dialog', { name: 'Choose a route' });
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
    card.getByRole('button', { name: 'Choose a route' }),
  ).toBeVisible();
});

/** Answers the sport of the files just chosen */
async function saveSport(page: Page, field: string, sport: string) {
  const dialog = page.getByRole('dialog', { name: 'Upload GPX' });
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await dialog.getByRole('combobox', { name: field }).click();
  await page.getByRole('option', { name: sport, exact: true }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
}

/** The form of a new session */
async function openComposer(page: Page, path = '/dashboard/calendar') {
  await page.goto(path);
  const day = page.locator('[data-calendar-day]').nth(9);
  await day.hover();
  await day.locator('[data-calendar-day-plan]').click();
  await page.getByRole('menuitem', { name: 'Plan a session' }).click();
  return page.locator('[data-session-composer]');
}

test('an athlete plans a repeated run with a route they keep', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await importRecentRun(request, athlete, 'RUNNING', 9, 30, 'River loop');
  await signIn(page, athlete);
  await page.goto('/dashboard/calendar');
  await page.getByRole('link', { name: 'My routes' }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'Heath loop.gpx',
    mimeType: 'application/gpx+xml',
    buffer: Buffer.from(
      '<gpx version="1.1" creator="e2e" xmlns="http://www.topografix.com/GPX/1/1"><rte><rtept lat="51.10" lon="13.70"><ele>180</ele></rtept><rtept lat="51.11" lon="13.72"><ele>245</ele></rtept><rtept lat="51.12" lon="13.74"><ele>210</ele></rtept></rte></gpx>',
    ),
  });
  await saveSport(page, 'Heath loop.gpx', 'Running');
  const kept = page.locator('[data-coach-route]');
  await expect(kept).toHaveText([/Heath loop.*Running/]);

  // The file's own altitudes, and where they are on the map
  await kept.getByRole('button', { name: /^Heath loop/ }).click();
  const preview = page.getByRole('dialog', { name: 'Heath loop' });
  const profile = preview.locator('[data-route-profile]');
  await expect(profile).toContainText('180 m – 245 m');
  await expect(profile.locator('[data-route-climb] dd')).toHaveText([
    '65 m',
    '35 m',
    /^max \d\.\d%$/,
  ]);
  await profile.getByRole('img', { name: 'Elevation profile' }).hover();
  await expect(profile).toContainText(/· 245 m · [+-]\d(\.\d)?%/);
  // The route and the point
  await expect(preview.locator('.leaflet-overlay-pane path')).toHaveCount(2);
  await page.keyboard.press('Escape');

  const form = await openComposer(page);
  await form.locator('[data-session-name]').fill('Weekly loop');
  const field = form.locator('[data-route-field]');
  // Only where there is a way to follow
  await form.locator('[data-sport-chip="SWIMMING"]').click();
  await expect(field).toHaveCount(0);
  await form.locator('[data-sport-chip="RUNNING"]').click();
  await field.getByRole('button', { name: 'Choose a route' }).click();
  await page.getByRole('tab', { name: 'My routes' }).click();
  await kept.getByRole('button').click();
  await page.getByRole('button', { name: 'Use this route' }).click();
  await expect(field).toContainText('Heath loop');
  await form.getByRole('combobox', { name: 'Repeat' }).click();
  await page.getByRole('option', { name: 'Every week', exact: true }).click();
  const repeated = page.waitForResponse((res) => res.url().includes('/repeat'));
  await form.locator('[data-event-submit]').click();
  await expect(form).toBeHidden();
  const copies = (await (await repeated).json()) as { eventId: number }[];
  expect(copies.length).toBeGreaterThan(1);
  const routeOf = async (eventId: number) => {
    const res = await request.get(`${API_URL}/event/${eventId}/route`, {
      headers: apiHeaders(undefined, athlete.accessToken),
    });
    return ((await res.json()) as { route: { name: string } | null }).route
      ?.name;
  };
  for (const { eventId } of copies) {
    expect(await routeOf(eventId)).toBe('Heath loop');
  }

  // Changed from the form too, for the following ones as well
  await page.reload();
  const card = page.locator('.calendar-event', { hasText: 'Weekly loop' });
  await card.first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(field).toContainText('Heath loop');
  await field.getByRole('button', { name: 'Change' }).click();
  await page.locator('[data-route-candidate]').click();
  await page.getByRole('button', { name: 'Use this route' }).click();
  await expect(field).toContainText('River loop');
  await form.locator('[data-event-submit]').click();
  await page.getByRole('button', { name: /following/i }).click();
  await expect(form).toBeHidden();
  for (const { eventId } of copies) {
    expect(await routeOf(eventId)).toBe('River loop');
  }
});

test('plans a ride with the routes of rides', async ({ page, request }) => {
  const athlete = await createAthlete(request);
  await importRecentRun(request, athlete, 'RUNNING', 7, 30, 'River loop');
  await importRecentRun(request, athlete, 'CYCLING', 9, 60, 'Road');
  await importRecentRun(request, athlete, 'GRAVEL_RIDE', 8, 60, 'Forest');
  await signIn(page, athlete);
  const form = await openComposer(page);
  await form.locator('[data-session-name]').fill('Long ride');
  await form.locator('[data-sport-chip="CYCLING"]').click();
  await form.getByRole('button', { name: 'Choose a route' }).click();
  const rides = page.locator('[data-route-candidate]');
  await expect(rides).toHaveText([/Forest/, /Road/]);
  const sport = page.locator('[data-route-sport-filter]');
  await sport.click();
  await page.getByRole('option', { name: 'All sports' }).click();
  await expect(rides).toHaveCount(3);
  await sport.click();
  await page.getByRole('option', { name: 'Gravel Ride', exact: true }).click();
  await expect(rides).toHaveText([/Forest/]);
  await rides.click();
  await page.getByRole('button', { name: 'Use this route' }).click();
  await form.locator('[data-event-submit]').click();
  await expect(form).toBeHidden();
  await page.locator('.calendar-event', { hasText: 'Long ride' }).click();
  await expect(page.locator('[data-training-route]')).toContainText(
    'From “Forest”',
  );
});

test('plans a roller ski session, its own routes before snow tracks', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await importRecentRun(request, athlete, 'RUNNING', 7, 30, 'River loop');
  await importRecentRun(request, athlete, 'NORDIC_SKI', 8, 60, 'Snow track');
  await signIn(page, athlete);
  await page.goto('/dashboard/routes');
  const file = (name: string, type: string) => ({
    name: `${name}.gpx`,
    mimeType: 'application/gpx+xml',
    buffer: Buffer.from(
      `<gpx version="1.1" creator="e2e" xmlns="http://www.topografix.com/GPX/1/1"><trk><type>${type}</type><trkseg><trkpt lat="51.10" lon="13.70"/><trkpt lat="51.11" lon="13.72"/></trkseg></trk></gpx>`,
    ),
  });
  // As Garmin and Strava name them
  await page
    .locator('input[type="file"]')
    .setInputFiles([
      file('Ridge', 'skate_skiing_ws'),
      file('Smooth tarmac', '8'),
    ]);
  const dialog = page.getByRole('dialog', { name: 'Upload GPX' });
  await dialog.getByRole('button', { name: 'Save' }).click();
  const kept = page.locator('[data-coach-route]');
  await expect(kept).toHaveText([
    /Ridge.*Nordic Skiing/,
    /Smooth tarmac.*Roller Skiing/,
  ]);

  const form = await openComposer(page);
  await form.locator('[data-session-name]').fill('Double poling');
  await form.getByRole('combobox', { name: 'Other sport' }).click();
  await page.getByRole('option', { name: 'Roller Skiing' }).click();
  await form.getByRole('button', { name: 'Choose a route' }).click();
  await expect(page.locator('[data-route-candidate]')).toHaveText([
    /Snow track/,
  ]);
  await page.getByRole('tab', { name: 'My routes' }).click();
  await expect(kept).toHaveText([/Smooth tarmac/, /Ridge/]);
  await kept.first().getByRole('button').click();
  await page.getByRole('button', { name: 'Use this route' }).click();
  await form.locator('[data-event-submit]').click();
  await expect(form).toBeHidden();
  await page.locator('.calendar-event', { hasText: 'Double poling' }).click();
  await expect(page.locator('[data-training-route]')).toContainText(
    'Smooth tarmac',
  );
});

test('a coach chooses among the runs of the athlete in a new session', async ({
  page,
  request,
}) => {
  const { coach, athlete, athleteId } = await createCoachWithAthlete(request);
  await importRecentRun(request, athlete, 'RUNNING', 9, 30, 'River loop');
  await signIn(page, coach);
  const form = await openComposer(page, `/dashboard/calendar/${athleteId}`);
  await form.locator('[data-session-name]').fill('Coached run');
  await form.locator('[data-sport-chip="RUNNING"]').click();
  await form.getByRole('button', { name: 'Choose a route' }).click();
  await page.locator('[data-route-candidate]').click();
  await page.getByRole('button', { name: 'Use this route' }).click();
  await form.locator('[data-event-submit]').click();
  await expect(form).toBeHidden();
  await page.locator('.calendar-event', { hasText: 'Coached run' }).click();
  await expect(page.locator('[data-training-route]')).toContainText(
    'From “River loop”',
  );
});

test('a coach plans a run on a route of their own', async ({
  browser,
  page,
  request,
}) => {
  const { coach, athlete, athleteId } = await createCoachWithAthlete(request);
  await importRecentRun(request, athlete, 'RUNNING', 9, 30, 'River loop');
  await planRun(request, coach, athleteId);

  await signIn(page, coach);
  await page.goto('/dashboard/routes');
  await expect(page.getByText('No routes yet.')).toBeVisible();
  const file = (name: string, body: string) => ({
    name,
    mimeType: 'application/gpx+xml',
    buffer: Buffer.from(
      `<gpx version="1.1" creator="e2e" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`,
    ),
  });
  // A drawn route has neither times nor altitude
  await page
    .locator('input[type="file"]')
    .setInputFiles([
      file(
        'Höhenweg.gpx',
        '<rte><rtept lat="51.10" lon="13.70"/><rtept lat="51.12" lon="13.74"/><rtept lat="51.10" lon="13.78"/></rte>',
      ),
      file('empty.gpx', ''),
    ]);
  await saveSport(page, 'Sport for all files', 'Trail Running');
  await expect(page.getByRole('alert')).toHaveText(
    'empty.gpx: There is no track or route in this file.',
  );
  const kept = page.locator('[data-coach-route]');
  await expect(kept).toHaveText([/Höhenweg/]);
  await kept.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Heath loop');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(kept).toHaveText([/Heath loop/]);

  await page.goto(`/dashboard/calendar/${athleteId}?view=week`);
  await page.getByText('Easy run').first().click();
  const card = page.locator('[data-training-route]');
  await card.getByRole('button', { name: 'Choose a route' }).click();
  await expect(page.locator('[data-route-candidate]')).toHaveText([
    /River loop/,
  ]);
  await page.getByRole('tab', { name: 'My routes' }).click();
  await kept.getByRole('button').click();
  await page.getByRole('button', { name: 'Use this route' }).click();
  await expect(card).toContainText('Heath loop');

  // The session keeps its copy
  await page.goto('/dashboard/routes');
  await kept.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(kept).toHaveCount(0);

  const theirs = await pageAs(browser, athlete);
  await theirs.goto('/dashboard/calendar?view=week');
  await theirs.getByText('Easy run').first().click();
  const planned = theirs.locator('[data-training-route]');
  await expect(planned).toContainText('Heath loop');
  await expect(planned.locator('.leaflet-container')).toBeVisible();
});
