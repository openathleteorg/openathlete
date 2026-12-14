import { expect, test } from '@playwright/test';

import { trackPageProblems } from '../../support/page-health';

test("what's new opens from the user menu and counts as read", async ({
  page,
}) => {
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/calendar');

  await page.locator('[data-sidebar="footer"] button').last().click();
  await page.getByRole('menuitem', { name: "What's new" }).click();

  const view = page.locator('[data-whats-new]');
  await expect(view.locator('[data-whats-new-entry]').first()).toBeVisible();
  await expect(
    view.locator('[data-whats-new-entry] img').first(),
  ).toBeVisible();
  // Without Stripe: no plan to tell apart, no lock, no Supporter mention
  await expect(view.locator('[data-whats-new-filter]')).toHaveCount(0);
  await expect(view.locator('[data-whats-new-status]')).toHaveCount(0);
  await expect(view.locator('[data-supporter-lock]')).toHaveCount(0);
  await expect(view.locator('[data-early-access]')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(page.locator('[data-whats-new-dot]')).toHaveCount(0);
  expect(problems).toEqual([]);
});
