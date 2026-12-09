import { type APIRequestContext, expect, test } from '@playwright/test';

import { type TestUser, apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

const LINK =
  '/add-competition?name=Lake+Trail&date=2027-05-02&time=07:30' +
  '&sport=TRAIL_RUNNING&distance=42195&elevation=2500&location=Annecy' +
  '&link=Website|https://example.com/race&link=Unsafe|http://example.com' +
  '&source=example&ref=race-42&utm_source=example';

async function raceOf(request: APIRequestContext, athlete: TestUser) {
  const response = await request.get(
    `${API_URL}/event/competition-by-ref?source=example&ref=race-42`,
    { headers: apiHeaders(undefined, athlete.accessToken) },
  );
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as { event: Record<string, unknown> | null })
    .event;
}

test('a race opened signed out waits through sign-in, and is saved only by the athlete', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);

  await page.goto(LINK);
  await expect(
    page.getByRole('heading', { name: 'Add Lake Trail to your calendar' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Log in' })).toBeVisible();

  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  await page.goto('/dashboard');
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Plan a competition' }),
  ).toBeVisible();
  await expect(dialog.getByText('Sent by example.com')).toBeVisible();
  await expect(dialog.getByLabel('Event Name')).toHaveValue('Lake Trail');
  await expect(dialog.getByLabel('Location')).toHaveValue('Annecy');
  // The http link was dropped, the https one kept
  await expect(dialog.getByLabel('Link (https)')).toHaveCount(1);
  await expect(dialog.getByLabel('Link (https)')).toHaveValue(
    'https://example.com/race',
  );
  // Nothing written before the athlete saves
  expect(await raceOf(request, athlete)).toBeNull();

  await dialog.locator('[data-event-submit]').click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(() => raceOf(request, athlete))
    .toMatchObject({
      name: 'Lake Trail',
      sport: 'TRAIL_RUNNING',
      goalDistance: 42195,
      locationName: 'Annecy',
      links: [{ label: 'Website', url: 'https://example.com/race' }],
      source: 'example',
      externalId: 'race-42',
    });
  expect(problems).toEqual([]);

  // The same link again opens the race already added
  await page.goto(LINK);
  await expect(page.locator('[data-competition-already-added]')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Edit the competition' }),
  ).toBeVisible();
});

test('a link without a name or a valid date says so', async ({ page }) => {
  await page.goto('/add-competition?name=Lake+Trail&date=2027-02-30');
  await expect(
    page.getByRole('heading', { name: 'This race link is incomplete' }),
  ).toBeVisible();
});
