import { expect, test } from '@playwright/test';

import { createCoachWithAthlete } from '../../support/api';
import { signIn } from '../../support/browser';

// This app calls its API from another origin, as on openathlete.org, so the
// browser applies the API's CORS rules to the switch (#464). The app of
// tests/web/ai-agents.spec.ts uses one origin, where it never does.

test("an athlete allows a coach's AI assistant with the API on another origin", async ({
  page,
  request,
}) => {
  const { athlete } = await createCoachWithAthlete(request);
  await signIn(page, athlete);
  await page.goto('/dashboard/settings?tab=coaches');
  const access = page.locator('[id^="coach-ai-access-"]');
  await expect(access).not.toBeChecked();
  await access.click();
  await expect(access).toBeChecked();

  // Saved, and withdrawn the same way
  await page.reload();
  await expect(access).toBeChecked();
  await access.click();
  await expect(access).not.toBeChecked();
  await page.reload();
  await expect(access).not.toBeChecked();
});
