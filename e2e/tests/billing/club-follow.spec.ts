import { type APIRequestContext, expect, test } from '@playwright/test';

import { type TestUser, apiHeaders, createAthlete } from '../../support/api';
import { joinClubAsAthlete } from '../../support/billing';
import { signIn } from '../../support/browser';
import { BILLING_API_URL } from '../../support/env';

// Where plans are sold, a club no longer opens its athletes' calendars to
// its coaches: its sessions are for everyone, and a coach follows athletes
// one by one, each counting in their own limit of athletes.

async function newClub(request: APIRequestContext, owner: TestUser) {
  const created = await request.post(`${BILLING_API_URL}/club`, {
    headers: apiHeaders(undefined, owner.accessToken),
    data: { name: 'Lakeside Runners' },
  });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { clubId: number }).clubId;
}

const coachedCount = async (request: APIRequestContext, coach: TestUser) => {
  const response = await request.get(
    `${BILLING_API_URL}/subscription/current`,
    {
      headers: apiHeaders(undefined, coach.accessToken),
    },
  );
  expect(response.status()).toBe(200);
  return ((await response.json()) as { coaching: { athletes: number } | null })
    .coaching?.athletes;
};

test('a coach follows a club athlete individually, and it counts', async ({
  page,
  request,
}) => {
  const owner = await createAthlete(request, {
    roles: ['COACH'],
    firstName: 'Coach',
  });
  const ana = await createAthlete(request, { firstName: 'Ana' });
  const clubId = await newClub(request, owner);
  joinClubAsAthlete(clubId, ana.email);

  await signIn(page, owner);
  await page.goto(`/dashboard/settings?tab=clubs&club=${clubId}`);
  const row = page.locator(`[data-club-member="${ana.email}"]`);
  const calendar = row.getByRole('link', { name: 'View calendar' });
  // A phone reaches the calendar from the sidebar: the row has no link there
  const wide = (page.viewportSize()?.width ?? 0) >= 640;
  // In the club, not followed: no calendar to open
  await expect(row.locator('[data-club-follow]')).toBeVisible();
  await expect(calendar).toHaveCount(0);
  expect(await coachedCount(request, owner)).toBe(0);

  await row.locator('[data-club-follow]').click();
  await expect(page.getByText(/You now follow/)).toBeVisible();
  if (wide) await expect(calendar).toBeVisible();
  await expect(row.locator('[data-club-follow]')).toHaveCount(0);
  expect(await coachedCount(request, owner)).toBe(1);

  await row.getByRole('button', { name: /Actions/ }).click();
  await page.locator('[data-club-unfollow]').click();
  await expect(row.locator('[data-club-follow]')).toBeVisible();
  expect(await coachedCount(request, owner)).toBe(0);
});
