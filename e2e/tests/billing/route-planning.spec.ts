import { type APIRequestContext, expect, test } from '@playwright/test';

import { importRecentRun } from '../../support/activities';
import { type TestAthlete, apiHeaders, createAthlete } from '../../support/api';
import { setPlan } from '../../support/billing';
import { signIn } from '../../support/browser';
import { API_URL, BILLING_API_URL } from '../../support/env';

// Routes for running sessions on the instance with billing: Supporters have
// them first, everyone else later. The planner itself is tested without
// billing, in web/route-planner.spec.ts

/** Skips a test about the lock once the feature is open to everyone */
async function skipOnceOpen(request: APIRequestContext, athlete: TestAthlete) {
  const current = await request.get(`${BILLING_API_URL}/subscription/current`, {
    headers: apiHeaders(undefined, athlete.accessToken),
  });
  const { features } = (await current.json()) as {
    features: Record<string, { available: boolean }>;
  };
  test.skip(
    features['training-routes'].available,
    'The early access is over: remove this test with it',
  );
}

/** What each request that plans, or spends the key's limit, answers */
async function answers(request: APIRequestContext, athlete: TestAthlete) {
  const headers = apiHeaders(undefined, athlete.accessToken);
  const point = [51.05, 13.73];
  const send = async (
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    data?: object,
  ) => {
    const response = await request.fetch(`${BILLING_API_URL}${path}`, {
      method,
      headers,
      data,
    });
    const body = (await response.json()) as { code?: string };
    return `${response.status()} ${body.code ?? ''}`.trim();
  };
  return {
    plan: await send('POST', '/route-plan', {
      points: [point],
      distance: 10_000,
    }),
    snap: await send('POST', '/route-plan/snap', { point }),
    places: await send('GET', '/route-plan/places?q=Altmarkt'),
    keep: await send('POST', '/coach-route/planned', {}),
    surfaces: await send('POST', '/event/1/route/surfaces'),
    saveKey: await send('PUT', '/routing-service', {}),
    refresh: await send('POST', '/routing-service/refresh'),
  };
}

/** A run today with the route of an earlier one, set without any lock */
async function runWithRoute(request: APIRequestContext, athlete: TestAthlete) {
  const headers = apiHeaders(undefined, athlete.accessToken);
  const earlier = await importRecentRun(request, athlete, 'RUNNING', 9, 30);
  const start = new Date();
  start.setUTCHours(17, 0, 0, 0);
  const created = await request.post(`${API_URL}/event`, {
    headers,
    data: {
      type: 'TRAINING',
      name: 'Easy run',
      description: '',
      sport: 'RUNNING',
      startDate: start.toISOString(),
      endDate: new Date(start.getTime() + 3600_000).toISOString(),
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { eventId } = (await created.json()) as { eventId: number };
  const set = await request.put(`${API_URL}/event/${eventId}/route`, {
    headers,
    data: { activityEventId: earlier.eventId },
  });
  expect(set.status(), await set.text()).toBe(200);
}

test('a free account finds route planning locked, on the server too', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await skipOnceOpen(request, athlete);

  const locked = '403 FEATURE_LOCKED';
  expect(await answers(request, athlete)).toEqual({
    plan: locked,
    snap: locked,
    places: locked,
    keep: locked,
    surfaces: locked,
    saveKey: locked,
    refresh: locked,
  });
  // A key saved before can still be seen and removed
  const headers = apiHeaders(undefined, athlete.accessToken);
  const key = `${BILLING_API_URL}/routing-service`;
  expect((await request.get(key, { headers })).status()).toBe(200);
  expect((await request.delete(key, { headers })).status()).toBe(200);

  await signIn(page, athlete);
  const panel = page.locator('[data-locked-feature="training-routes"]');
  for (const path of [
    '/dashboard/routes',
    '/dashboard/routes/plan',
    '/dashboard/settings?tab=connectors',
  ]) {
    await page.goto(path);
    await expect(panel).toBeVisible();
    await expect(page.locator('a[href$="/routes/plan"]')).toHaveCount(0);
    await expect(page.locator('#route-key, .leaflet-container')).toHaveCount(0);
  }
  // The paywall opens on a click only
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await panel.getByRole('button').first().click();
  await expect(page.getByRole('dialog')).toContainText('elevation profile');
});

test('a free account keeps the route its session already has', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await skipOnceOpen(request, athlete);
  await runWithRoute(request, athlete);

  await signIn(page, athlete);
  await page.goto('/dashboard/calendar?view=week');
  await page.getByText('Easy run').first().click();
  const card = page.locator('[data-training-route]');
  await expect(card.locator('.leaflet-container')).toBeVisible();
  await expect(card).toContainText('5.4');
  await expect(card.locator('[data-route-details]')).toHaveCount(0);
  await expect(card.getByRole('button', { name: /map|Change/ })).toHaveCount(0);
  await expect(card.locator('[data-route-gpx]')).toBeVisible();
  await card.getByRole('button', { name: 'Remove' }).click();
  await expect(
    card.locator('[data-locked-feature="training-routes"]'),
  ).toBeVisible();
});

test('a Supporter plans routes during early access', async ({
  page,
  request,
  isMobile,
}) => {
  const athlete = await createAthlete(request);
  setPlan(athlete.email, 'supporter');
  // Back to free afterwards: other tests read how many people pay
  try {
    // Past the lock: what is missing now is their own key
    const open = Object.values(await answers(request, athlete));
    expect(open).not.toContain('403 FEATURE_LOCKED');

    await signIn(page, athlete);
    await page.goto('/dashboard/settings?tab=connectors');
    await expect(page.locator('#route-key')).toBeVisible();
    await page.goto('/dashboard/routes');
    if (isMobile) {
      await expect(page.getByText('on a computer or tablet')).toBeVisible();
    } else {
      await page.getByRole('link', { name: 'Plan on the map' }).click();
      await expect(page.getByRole('link', { name: 'Add a key' })).toBeVisible();
    }
    await expect(page.locator('[data-locked-feature]')).toHaveCount(0);
  } finally {
    setPlan(athlete.email, 'free');
  }
});
