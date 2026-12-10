import { type APIRequestContext, expect, test } from '@playwright/test';

import { type TestUser, apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL, BILLING_API_URL } from '../../support/env';

// The coach tools preview: 30 days of the coach tools at a coach's first
// athlete, here the demo one, on the instance with billing only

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

test('the first athlete, even a demo one, opens the coach tools for 30 days, and only them', async ({
  page,
  request,
}) => {
  const coach = await newCoach(request);
  expect(
    (await current(request, coach)).features['coach-columns'],
  ).toMatchObject({ available: false, reason: 'locked' });

  await addDemo(request, coach, BILLING_API_URL);
  const after = await current(request, coach);
  // The demo counts in no limit, and the trial is still the coach's to take
  expect(after).toMatchObject({
    maxAthletes: 5,
    coaching: { athletes: 0, trial: { status: 'available' } },
  });
  const days =
    (Date.parse(after.coaching!.previewEndsAt!) - Date.now()) / 86_400_000;
  expect(days).toBeGreaterThan(29);
  expect(days).toBeLessThanOrEqual(30);
  expect(after.features['coach-columns']).toMatchObject({ available: true });
  expect(after.features['lab']).toMatchObject({ available: false });

  await signIn(page, coach);
  await page.goto('/dashboard/coach');
  await expect(page.locator('[data-coach-tools-preview-banner]')).toContainText(
    'You have the coach tools until',
  );
  await expect(page.locator('[data-demo-athlete-notice]')).toBeVisible();
});

test('an instance without billing gives no preview', async ({ request }) => {
  const coach = await newCoach(request);
  await addDemo(request, coach, API_URL);
  expect((await current(request, coach, API_URL)).coaching).toBeNull();
  // Same database: the instance with billing sees no preview either
  expect((await current(request, coach)).coaching?.previewEndsAt).toBeNull();
});
