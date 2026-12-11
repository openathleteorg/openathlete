import { type APIRequestContext, expect, test } from '@playwright/test';

import {
  type TestUser,
  apiHeaders,
  createCoachWithAthlete,
} from '../../support/api';
import { setPlan } from '../../support/billing';
import { signIn } from '../../support/browser';
import { API_URL, BILLING_API_URL } from '../../support/env';

// The athlete state tools (readiness, monitoring view, staff report, bulk
// entry, custom measures): locked for a free coach on the instance with
// billing, open to a Supporter in early access, and to everyone without
// billing

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** Status of each tool's endpoint for this coach on this instance */
async function statuses(
  request: APIRequestContext,
  coach: TestUser,
  athleteId: number,
  api: string,
) {
  const headers = apiHeaders(undefined, coach.accessToken);
  const report = await request.get(`${api}/coach/report`, { headers });
  const view = await request.get(
    `${api}/coach/athletes/${athleteId}/monitoring`,
    { headers, params: { from: day(-27), to: day(0) } },
  );
  const bulk = await request.post(`${api}/metric/bulk`, {
    headers,
    data: {
      date: day(0),
      cells: [{ athleteId, key: 'WEIGHT', value: 64.2 }],
    },
  });
  const measure = await request.post(`${api}/coach/custom-metrics`, {
    headers,
    data: { name: 'CMJ', unit: 'cm', direction: 'UP' },
  });
  return {
    report: report.status(),
    view: view.status(),
    bulk: bulk.status(),
    measure: measure.status(),
    lockedCode: report.ok()
      ? null
      : ((await report.json()) as { code?: string }).code,
  };
}

test('a free coach finds the athlete state tools locked, with the paywall one click away', async ({
  page,
  request,
}) => {
  const { coach, athleteId } = await createCoachWithAthlete(request);
  const locked = await statuses(request, coach, athleteId, BILLING_API_URL);
  expect(locked).toMatchObject({
    report: 403,
    view: 403,
    bulk: 403,
    measure: 403,
    lockedCode: 'FEATURE_LOCKED',
  });

  await signIn(page, coach);
  await page.goto('/dashboard/coach/report');
  const panel = page.locator('[data-locked-feature="coach-readiness"]');
  await expect(panel).toBeVisible();
  // The paywall opens on a click only
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await panel.getByRole('button').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('a Supporter coach has them during early access', async ({
  page,
  request,
}) => {
  const { coach, athleteId } = await createCoachWithAthlete(request);
  setPlan(coach.email, 'supporter');
  // Back to free afterwards: other tests read how many people pay (the
  // gauge shows from 25), and the stack's database is shared
  try {
    const open = await statuses(request, coach, athleteId, BILLING_API_URL);
    expect(open).toMatchObject({
      report: 200,
      view: 200,
      bulk: 200,
      measure: 201,
    });

    await signIn(page, coach);
    await page.goto('/dashboard/coach/report');
    await expect(page.locator('[data-staff-report-week]')).toBeVisible();
    await expect(page.locator('[data-locked-feature]')).toHaveCount(0);
  } finally {
    setPlan(coach.email, 'free');
  }
});

test('without billing every coach has them', async ({ request }) => {
  const { coach, athleteId } = await createCoachWithAthlete(request);
  const open = await statuses(request, coach, athleteId, API_URL);
  expect(open).toMatchObject({
    report: 200,
    view: 200,
    bulk: 200,
    measure: 201,
  });
});
