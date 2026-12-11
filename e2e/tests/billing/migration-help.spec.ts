import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete, createNewUser } from '../../support/api';
import { signIn } from '../../support/browser';
import { BILLING_API_URL } from '../../support/env';

test.use({ storageState: { cookies: [], origins: [] } });

// The instance with billing stands for the hosted one: it sets
// MIGRATION_HELP_NOTIFY_EMAIL but has no email transport, so no email leaves
// the stack

test('a coach with a team asks the team to move it with them', async ({
  page,
  request,
}) => {
  const user = await createNewUser(request);
  await signIn(page, user);

  await page.goto('/dashboard/onboarding');
  await page.getByRole('button', { name: /^Coach athletes/ }).click();
  await page.getByRole('button', { name: '6 to 20' }).click();
  await page.getByRole('button', { name: 'Final Surge' }).click();
  await expect(
    page.getByText('— Tristan, who builds OpenAthlete'),
  ).toBeVisible();
  await page
    .getByRole('button', {
      name: /^Do it with someone from the OpenAthlete team/,
    })
    .click();

  await expect(
    page.getByRole('button', { name: 'Final Surge' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Number of athletes').fill('14');
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
  const sent = page.waitForResponse(
    (response) =>
      response.url().endsWith('/migration/help') &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  expect((await sent).status()).toBe(204);

  await page.getByRole('button', { name: 'Reddit' }).click();
  await expect(
    page.getByRole('heading', { name: 'Your coach space is ready' }),
  ).toBeVisible();
  const me = await request.get(`${BILLING_API_URL}/user/me`, {
    headers: apiHeaders(undefined, user.accessToken),
  });
  expect(await me.json()).toMatchObject({ coachTeamSize: 'FROM_6_TO_20' });
});

test('an export the app cannot read goes to the team, who answers by email', async ({
  page,
  request,
}) => {
  const user = await createAthlete(request);
  await signIn(page, user);

  await page.goto('/dashboard/migration');
  await page.locator('[data-migration-source="OTHER"]').click();
  await expect(
    page.getByRole('heading', { name: 'Hand us your export' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  const target = page.locator('[data-migration-target]');
  if (await target.isVisible()) {
    await page.getByRole('button', { name: 'Next' }).click();
  }

  // Any kind of file: the team reads it
  await page.locator('[data-migration-files]').setInputFiles({
    name: 'plans-2026.xlsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('a spreadsheet of plans'),
  });
  await page.locator('[data-migration-note]').fill('My 14 athletes');
  await page.getByRole('button', { name: 'Hand it to the team' }).click();

  const review = page.locator('[data-migration-import="NEEDS_REVIEW"]');
  await expect(review).toBeVisible({ timeout: 60_000 });
  await expect(review).toContainText('Our team is on it');
  await expect(review).toContainText('within 2 working days');
});
