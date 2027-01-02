import { expect, test } from '@playwright/test';

import { apiHeaders, createCoachWithAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

test('a coach asks an athlete to allow their AI assistant', async ({
  page,
  request,
}) => {
  const { coach, athlete } = await createCoachWithAthlete(request);
  const coachHeaders = apiHeaders(undefined, coach.accessToken);
  const created = await request.post(`${API_URL}/mcp/tokens`, {
    headers: coachHeaders,
    data: { name: 'Coach agent', scopes: ['read'], expiresInDays: 30 },
  });
  expect(created.status(), await created.text()).toBe(201);

  await signIn(page, coach);
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/settings?tab=agents');
  // The coach has an agent already: the page says what it cannot use
  const notice = page.locator('[data-ai-access-notice]');
  await expect(notice).toBeVisible();
  const ask = page.getByRole('button', {
    name: /^Ask .+ to allow your AI assistant$/,
  });
  await ask.click();
  await expect(page.getByText(/^Asked on /)).toBeVisible();
  await expect(ask).toHaveCount(0);

  // Kept after a reload; once allowed, there is nobody left to ask
  await page.reload();
  await expect(page.getByText(/^Asked on /)).toBeVisible();
  const coaches = await request.get(`${API_URL}/mcp/coaches`, {
    headers: apiHeaders(undefined, athlete.accessToken),
  });
  const [{ coachUserId }] = (await coaches.json()) as {
    coachUserId: number;
  }[];
  const allowed = await request.put(`${API_URL}/mcp/coaches/${coachUserId}`, {
    headers: apiHeaders(undefined, athlete.accessToken),
  });
  expect(allowed.ok(), await allowed.text()).toBe(true);
  await page.reload();
  await expect(
    page.getByText('All your athletes have allowed your AI assistant.'),
  ).toBeVisible();
  await expect(notice).toHaveCount(0);
  expect(problems).toEqual([]);
});
