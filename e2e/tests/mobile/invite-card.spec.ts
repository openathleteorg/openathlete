import { expect, test } from '@playwright/test';

import { createAthlete } from '../../support/api';
import { pageAs, signIn } from '../../support/browser';
import { trackPageProblems } from '../../support/page-health';

// A fresh athlete: without a coach, the card offers to invite one
test.use({ storageState: { cookies: [], origins: [] } });

test('the invitation card stays until dismissed, then is away on every device', async ({
  browser,
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/today');

  const card = page.locator('[data-invite-card]');
  await expect(card).toBeVisible();
  // A self-hosted image has no website to send a training partner to
  await expect(
    card.getByRole('button', { name: 'Invite a training partner' }),
  ).toHaveCount(0);

  // Shown again on the next visit until the athlete closes it
  await page.reload();
  await expect(card).toBeVisible();
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      response.url().endsWith('/user') &&
      response.ok(),
  );
  await card.getByRole('button', { name: 'Hide' }).tap();
  await expect(card).toHaveCount(0);
  await saved;

  // The account remembers it: another device does not show it either
  const other = await pageAs(browser, athlete);
  const coaches = other.waitForResponse((response) =>
    response.url().endsWith('/athlete/coaches'),
  );
  await other.goto('/dashboard/today');
  await coaches;
  await expect(other.getByRole('heading', { level: 2 }).first()).toBeVisible();
  await expect(other.locator('[data-invite-card]')).toHaveCount(0);
  await other.close();
  expect(problems).toEqual([]);
});

test('inviting a coach from the card puts it away, the invitation still open', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  await page.goto('/dashboard/today');

  const card = page.locator('[data-invite-card]');
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      response.url().endsWith('/user') &&
      response.ok(),
  );
  await card.getByRole('button', { name: 'Invite your coach' }).tap();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Invite a coach' }),
  ).toBeVisible();
  await expect(card).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).tap();
  await expect(dialog).toHaveCount(0);

  await saved;
  const me = page.waitForResponse((response) =>
    response.url().endsWith('/user/me'),
  );
  await page.reload();
  await me;
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
  await expect(card).toHaveCount(0);
});
