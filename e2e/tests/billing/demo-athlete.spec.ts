import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete, linkCoach } from '../../support/api';
import { signIn } from '../../support/browser';
import { BILLING_API_URL } from '../../support/env';

// The instance with billing locks the coach tools of a free coach. Their
// demo athlete is where they try them: today's state, the monitoring view
// and a digest written in advance open there, and on no real athlete
test('a free coach tries the coach tools on the demo athlete, and on it only', async ({
  page,
  request,
  isMobile,
}) => {
  test.slow();
  const coach = await createAthlete(request, {
    roles: ['COACH'],
    firstName: 'Coach',
  });
  const headers = apiHeaders(undefined, coach.accessToken);
  const added = await request.post(`${BILLING_API_URL}/coach/demo-athlete`, {
    headers,
  });
  expect(added.status(), await added.text()).toBe(201);
  const { athleteId: demoId } = (await added.json()) as { athleteId: number };
  // An athlete of their own, invited after: the locks stay on them
  await linkCoach(request, coach, await createAthlete(request));

  const dashboard = (await (
    await request.get(`${BILLING_API_URL}/coach/dashboard`, { headers })
  ).json()) as {
    athletes: {
      athleteId: number;
      demo: boolean;
      readiness: { locked?: true; level?: string };
    }[];
  };
  const demo = dashboard.athletes.find((row) => row.demo)!;
  const real = dashboard.athletes.find((row) => !row.demo)!;
  expect(demo.athleteId).toBe(demoId);
  // The dip the demo comes with shows as it would for a paying coach
  expect(demo.readiness.level).toBe('alert');
  expect(real.readiness).toEqual({ locked: true });

  const monitoring = (athleteId: number) =>
    request.get(
      `${BILLING_API_URL}/coach/athletes/${athleteId}/monitoring?from=2000-01-01&to=2000-01-07`,
      { headers },
    );
  expect((await monitoring(demoId)).status()).toBe(200);
  expect((await monitoring(real.athleteId)).status()).toBe(403);

  // The dashboard table and its cells are the desktop's
  test.skip(isMobile, 'the API half ran; the table is the desktop one');
  await signIn(page, coach);
  await page.goto('/dashboard/coach');
  await expect(page.locator('[data-demo-athlete-tools]')).toContainText(
    'tools of the Coach plans are open',
  );
  await expect(page.locator('[data-readiness-locked]')).toHaveCount(1);

  await page.goto(`/dashboard/monitoring/${demoId}`);
  await expect(page.locator('[data-monitoring-view]')).toBeVisible();
  await page.goto(`/dashboard/monitoring/${real.athleteId}`);
  await expect(page.locator('[data-monitoring-view]')).toHaveCount(0);

  await page.goto(`/dashboard/calendar/${demoId}`);
  const digest = page.locator('[data-ai-insight="ai-athlete-digest"]');
  await expect(digest).toHaveAttribute('data-ai-insight-status', 'ready');
  await expect(digest).toContainText('Alex completed the eight weeks');
  // No digest of a real athlete without the plan
  await page.goto(`/dashboard/calendar/${real.athleteId}`);
  await expect(
    page.locator('[data-ai-insight="ai-athlete-digest"]'),
  ).toHaveAttribute('data-ai-insight-status', 'idle');
});
