import {
  type APIRequestContext,
  type Locator,
  type Page,
  expect,
  test,
} from '@playwright/test';

import {
  type TestUser,
  apiHeaders,
  createAthlete,
  linkCoach,
} from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

const headers = (user: TestUser) => apiHeaders(undefined, user.accessToken);

async function athleteIds(request: APIRequestContext, coach: TestUser) {
  const response = await request.get(`${API_URL}/athlete/coached`, {
    headers: headers(coach),
  });
  const athletes = (await response.json()) as {
    athleteId: number;
    user: { firstName: string };
  }[];
  return Object.fromEntries(
    athletes.map(({ athleteId, user }) => [user.firstName, athleteId]),
  );
}

// Raw mouse moves, in steps, as dnd-kit expects a real drag
async function drag(page: Page, from: Locator, to: Locator) {
  const start = (await from.boundingBox())!;
  const end = (await to.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, {
    steps: 12,
  });
  await page.mouse.up();
}

test('a coach aligns the sessions of two athletes side by side', async ({
  page,
  request,
}) => {
  test.slow();
  const ana = await createAthlete(request, { firstName: 'Ana' });
  const ben = await createAthlete(request, { firstName: 'Ben' });
  const coach = await createAthlete(request, {
    roles: ['COACH'],
    firstName: 'Coach',
  });
  await linkCoach(request, coach, ana);
  await linkCoach(request, coach, ben);
  const { Ana, Ben } = await athleteIds(request, coach);

  // Ben rides on Tuesday 10 March 2026, and can only run that Thursday
  const created = await request.post(`${API_URL}/event`, {
    headers: headers(coach),
    data: {
      type: 'TRAINING',
      name: 'Long ride',
      sport: 'CYCLING',
      description: '',
      goalDuration: 3600,
      athleteId: Ben,
      startDate: '2026-03-10T16:00:00Z',
      endDate: '2026-03-10T17:00:00Z',
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const trip = await request.post(`${API_URL}/cycle`, {
    headers: headers(ben),
    data: {
      name: 'Hotel week',
      description: '',
      kind: 'TRAVEL',
      allowedSports: ['RUNNING'],
      startDate: '2026-03-12T12:00:00Z',
      endDate: '2026-03-13T12:00:00Z',
    },
  });
  expect(trip.ok(), await trip.text()).toBeTruthy();

  await signIn(page, coach);
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/coach');
  const entry = page.locator('[data-side-by-side-button]');
  await expect(entry.locator('[data-supporter-lock]')).toHaveCount(0);
  await entry.click();
  await expect(page.locator('[data-side-by-side]')).toBeVisible();

  await page.goto(
    `/dashboard/coach/side-by-side?left=${Ana}&right=${Ben}&week=2026-03-09`,
  );
  const cell = (athleteId: number, day: string) =>
    page.locator(`[data-board-cell="${athleteId}/${day}"]`);
  const ride = page
    .locator('[data-board-session]')
    .filter({ hasText: 'Long ride' });
  await expect(cell(Ben, '2026-03-10')).toContainText('Long ride');
  await expect(cell(Ben, '2026-03-12')).toContainText('Hotel week');
  await expect(cell(Ana, '2026-03-12')).not.toContainText('Hotel week');

  // Onto the other athlete's side it is copied, and the undo removes the copy
  await drag(page, ride, cell(Ana, '2026-03-11'));
  await expect(cell(Ana, '2026-03-11')).toContainText('Long ride');
  await expect(cell(Ben, '2026-03-10')).toContainText('Long ride');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(cell(Ana, '2026-03-11')).not.toContainText('Long ride');
  await expect(cell(Ben, '2026-03-10')).toContainText('Long ride');

  // Within its own it moves, and the undo brings it back
  await drag(page, ride, cell(Ben, '2026-03-11'));
  await expect(cell(Ben, '2026-03-11')).toContainText('Long ride');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(cell(Ben, '2026-03-10')).toContainText('Long ride');

  // A day of the trip takes it too, and says what is in the way
  await drag(page, ride, cell(Ben, '2026-03-12'));
  await expect(cell(Ben, '2026-03-12')).toContainText('Long ride');
  await expect(
    page.getByText('Not possible during “Hotel week”: Cycling'),
  ).toBeVisible();

  // Saved: it is there after a reload, and a click opens it
  await page.reload();
  await expect(cell(Ben, '2026-03-12')).toContainText('Long ride');
  await ride.click();
  await expect(page.getByRole('dialog')).toContainText('Long ride');
  expect(problems).toEqual([]);
});
