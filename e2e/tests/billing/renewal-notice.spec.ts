import { expect, test } from '@playwright/test';

import { createAthlete } from '../../support/api';
import { setPlan } from '../../support/billing';
import { signIn } from '../../support/browser';

// The notice sent before a yearly renewal links straight to the
// cancellation: the link opens its confirmation, one click from the end

test('the link of the renewal notice opens the cancellation', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  setPlan(athlete.email, 'supporter');
  try {
    await signIn(page, athlete);
    await page.goto('/dashboard/settings?tab=subscription&cancel=1');
    const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await expect(dialog).toContainText(/cancel your subscription/i);
    // Closing it leaves the subscription as it was
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Cancel subscription' }),
    ).toBeVisible();
  } finally {
    // Other tests read how many people pay: back to free
    setPlan(athlete.email, 'free');
  }
});

test('the same link opens nothing for someone with nothing to cancel', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  await page.goto('/dashboard/settings?tab=subscription&cancel=1');
  await expect(page.getByRole('radio', { name: /Yearly/ })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
