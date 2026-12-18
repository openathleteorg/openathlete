import { expect, test } from '@playwright/test';

import { createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

// A coach without athletes lands on three ways to start and a checklist that
// follows their first steps
test('a new coach starts from the cards and the checklist counts their invitations', async ({
  page,
  request,
}) => {
  const coach = await createAthlete(request, {
    roles: ['ATHLETE', 'COACH'],
    firstName: 'Coach',
  });
  await signIn(page, coach);
  const problems = trackPageProblems(page);

  await page.goto('/dashboard/coach');
  const start = page.locator('[data-coach-empty]');
  await expect(start).toContainText('Where would you like to start?');
  await expect(start).toContainText('Your athletes pay nothing');
  // This instance has no help address: no card offers a team member
  await expect(
    start.getByRole('link', { name: /^Import from/ }),
  ).toHaveAttribute('href', /\/dashboard\/migration\?from=coach_dashboard/);
  await expect(page.locator('[data-demo-athlete-add]')).toBeVisible();

  const checklist = page.locator('[data-coach-checklist]');
  await expect(checklist.locator('[data-step]')).toHaveCount(4);
  await expect(checklist.locator('[data-done]')).toHaveCount(0);
  // The cards invite: the header's own button waits for them to leave
  await expect(page.locator('[data-coach-invite]')).toHaveCount(0);
  // A watch belongs to an athlete: the step says why its button invites
  await expect(checklist.locator('[data-step="workout"]')).toContainText(
    'start by inviting one',
  );

  // The invite card opens the join link and the addresses together
  await start.getByRole('button', { name: /^Invite my athletes/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-coach-join-link]')).toBeVisible();
  // The message to paste to the group comes with the link
  await expect(dialog.locator('[data-coach-join-link-message]')).toContainText(
    'free for you',
  );
  await expect(dialog.locator('[data-coach-join-link-url]')).toContainText(
    '/join/',
  );
  const stamp = Date.now();
  await dialog
    .getByRole('textbox', { name: /address/i })
    .fill(`first-${stamp}@example.com\nsecond-${stamp}@example.com`);
  await dialog.getByRole('button', { name: 'Invite (2)' }).click();
  await expect(dialog.getByTestId('invite-athletes-results')).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();

  // Two of three: the step stays open with its count
  await expect(checklist.locator('[data-step="invites"]')).toContainText(
    '2 of 3 invited',
  );
  // The choice is made: the cards leave, the checklist says what comes next
  await expect(start).toHaveCount(0);
  // ...and the next athletes stay one click away, from the header
  await page.locator('[data-coach-invite]').click();
  await expect(dialog.locator('[data-coach-join-link]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-demo-athlete-add]')).toBeVisible();
  await expect(checklist.locator('[data-done]')).toHaveCount(0);

  // A coach whose athletes have no watch skips that step: it counts as done
  await checklist
    .locator('[data-step="workout"]')
    .getByRole('button', { name: /^Skip/ })
    .click();
  await expect(checklist.locator('[data-done]')).toHaveCount(1);
  await expect(checklist.locator('[data-step="workout"]')).toHaveAttribute(
    'data-done',
  );
  await page.reload();
  await expect(checklist.locator('[data-done]')).toHaveCount(1);

  expect(problems).toEqual([]);
});
