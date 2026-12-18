import { type APIRequestContext, expect, test } from '@playwright/test';

import { type TestUser, apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL, BILLING_API_URL } from '../../support/env';

// The coach tools are the Coach plans': a first athlete, even the demo one,
// opens no preview of them any more (previews given in December 2026 run
// to their end, which the integration tests cover)

interface Current {
  maxAthletes: number | null;
  coaching: {
    athletes: number;
    trial: { status: string };
    previewEndsAt: string | null;
  } | null;
  features: Record<string, { available: boolean; reason: string }>;
}

const current = async (
  request: APIRequestContext,
  user: TestUser,
  api = BILLING_API_URL,
) =>
  (await (
    await request.get(`${api}/subscription/current`, {
      headers: apiHeaders(undefined, user.accessToken),
    })
  ).json()) as Current;

const addDemo = async (
  request: APIRequestContext,
  coach: TestUser,
  api: string,
) => {
  const added = await request.post(`${api}/coach/demo-athlete`, {
    headers: apiHeaders(undefined, coach.accessToken),
  });
  expect(added.status(), await added.text()).toBe(201);
};

const newCoach = (request: APIRequestContext) =>
  createAthlete(request, { roles: ['ATHLETE', 'COACH'], firstName: 'Coach' });

test('a first athlete, even a demo one, leaves the coach tools locked as Coach', async ({
  page,
  request,
}) => {
  const coach = await newCoach(request);
  await addDemo(request, coach, BILLING_API_URL);
  const after = await current(request, coach);
  // The demo counts in no limit, and gives no right
  expect(after).toMatchObject({
    maxAthletes: 5,
    coaching: {
      athletes: 0,
      trial: { status: 'available' },
      previewEndsAt: null,
    },
  });
  expect(after.features['coach-columns']).toMatchObject({
    available: false,
    reason: 'locked',
  });

  await signIn(page, coach);
  await page.goto('/dashboard/coach');
  await expect(page.locator('[data-demo-athlete-notice]')).toBeVisible();
  await expect(page.locator('[data-coach-tools-preview-banner]')).toHaveCount(
    0,
  );
});

test('an instance without billing limits nothing', async ({ request }) => {
  const coach = await newCoach(request);
  await addDemo(request, coach, API_URL);
  expect((await current(request, coach, API_URL)).coaching).toBeNull();
});
