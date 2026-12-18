import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

// The instance without billing: the demo athlete works, and nothing speaks
// of a preview, a plan or a lock
test('a coach without athletes tries the dashboard with a demo athlete, then removes it', async ({
  page,
  request,
}) => {
  test.slow();
  const coach = await createAthlete(request, {
    roles: ['ATHLETE', 'COACH'],
    firstName: 'Coach',
  });
  await signIn(page, coach);
  const problems = trackPageProblems(page);

  // The demo is also offered where the coach invites athletes, and opens
  // the coach dashboard
  await page.goto('/dashboard/settings?tab=athletes');
  await page.locator('[data-demo-athlete-add]').click();
  await expect(page).toHaveURL(/\/dashboard\/coach$/);

  const notice = page.locator('[data-demo-athlete-notice]');
  await expect(notice).toContainText('Alex (demo) is a demo athlete');
  // The demo athlete is no reason to stop inviting the real ones
  await expect(page.locator('[data-coach-empty]')).toBeVisible();
  await expect(page.getByText('Alex (demo)').first()).toBeVisible();
  await expect(page.locator('[data-coach-tools-preview-banner]')).toHaveCount(
    0,
  );

  // A real athlete of the coach's, with eight weeks behind it, which no one
  // can reach: no address shows
  const coached = (await (
    await request.get(`${API_URL}/athlete/coached`, {
      headers: apiHeaders(undefined, coach.accessToken),
    })
  ).json()) as { athleteId: number }[];
  expect(coached).toHaveLength(1);
  const dashboard = (await (
    await request.get(`${API_URL}/coach/dashboard`, {
      headers: apiHeaders(undefined, coach.accessToken),
    })
  ).json()) as {
    athletes: {
      demo: boolean;
      email: string | null;
      completedSessions: number;
    }[];
  };
  expect(dashboard.athletes).toMatchObject([{ demo: true, email: null }]);
  expect(dashboard.athletes[0].completedSessions).toBeGreaterThan(0);

  // Only for a coach without athletes
  const again = await request.post(`${API_URL}/coach/demo-athlete`, {
    headers: apiHeaders(undefined, coach.accessToken),
  });
  expect(again.status()).toBe(409);

  // Removed, the coach is back to having no athletes, and to the ways to start
  await notice.locator('[data-demo-athlete-remove]').click();
  // Eight weeks of data go with it: the notice leaves once they are gone
  await expect(notice).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('[data-coach-empty]')).toBeVisible();
  expect(
    (await (
      await request.get(`${API_URL}/athlete/coached`, {
        headers: apiHeaders(undefined, coach.accessToken),
      })
    ).json()) as unknown[],
  ).toHaveLength(0);

  expect(problems).toEqual([]);
});

// The generic removal is the demo's own: the demo goes with all its data
test('removing the demo athlete from the athletes settings deletes it, and its address never shows', async ({
  page,
  request,
}) => {
  test.slow();
  const coach = await createAthlete(request, {
    roles: ['ATHLETE', 'COACH'],
    firstName: 'Coach',
  });
  const headers = apiHeaders(undefined, coach.accessToken);
  const added = await request.post(`${API_URL}/coach/demo-athlete`, {
    headers,
  });
  expect(added.status()).toBe(201);
  const { athleteId } = (await added.json()) as { athleteId: number };
  const [listed] = (await (
    await request.get(`${API_URL}/athlete/coached`, { headers })
  ).json()) as { user: { email: string; demoOwnerId: number | null } }[];
  expect(listed.user).toMatchObject({ email: '' });
  expect(listed.user.demoOwnerId).not.toBeNull();

  await signIn(page, coach);
  const problems = trackPageProblems(page);

  // A Demo badge where an athlete's address would be, on both lists
  await page.goto('/dashboard/coach');
  await expect(page.locator('[data-demo-badge]').first()).toBeVisible();
  await page.goto('/dashboard/settings?tab=athletes');
  await expect(page.locator('[data-demo-badge]')).toBeVisible();
  await expect(page.getByText('demo.invalid')).toHaveCount(0);

  await page.getByRole('button', { name: 'Actions Alex (demo)' }).click();
  await page.locator('[data-remove-athlete]').click();
  await expect(
    page.getByText('The demo athlete and their sample training are deleted.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();

  // The coach has no athlete again, and stays where they were
  await expect(page.getByText('No athletes yet')).toBeVisible();
  expect(
    (await (
      await request.get(`${API_URL}/athlete/coached`, { headers })
    ).json()) as unknown[],
  ).toHaveLength(0);
  // Deleted, not only unlinked: its profile is gone
  const settings = await request.get(
    `${API_URL}/athlete/${athleteId}/settings`,
    { headers },
  );
  expect(settings.status()).toBe(404);

  expect(problems).toEqual([]);
});
