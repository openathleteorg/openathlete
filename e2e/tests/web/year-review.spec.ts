import { expect, test } from '@playwright/test';

import { importRecentRun } from '../../support/activities';
import { createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { trackPageProblems } from '../../support/page-health';
import { fakeToday, reviewYear } from '../../support/year-review';

test.use({ storageState: { cookies: [], origins: [] } });

test('announces the year review in December, then keeps it in the sidebar', async ({
  page,
  request,
}) => {
  const { year, firstDaysAgo } = reviewYear();
  const athlete = await createAthlete(request, { firstName: 'Camille' });
  for (let i = 0; i < 10; i++) {
    await importRecentRun(request, athlete, 'RUNNING', firstDaysAgo + i, 30);
  }
  await fakeToday(page, `${year}-12-20T10:00:00`);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);

  await page.goto('/dashboard');
  const announcement = page.getByRole('dialog', {
    name: `Your ${year} in review is here`,
  });
  await announcement.getByRole('button', { name: 'See my year' }).click();

  const story = page.getByRole('dialog', { name: `${year} in review` });
  await expect(story).toBeVisible();
  await expect(story.getByText('Camille').first()).toBeVisible();
  await story.getByRole('button', { name: 'Next' }).click();
  // Nothing is sold here: the story ends on inviting a coach (a self-hosted
  // image has no website for a partner), after the card to share, without
  // a word about Supporter
  for (let i = 0; i < 14; i++) await page.keyboard.press('ArrowRight');
  await expect(story.getByRole('button', { name: 'Next' })).toBeDisabled();
  await expect(
    story.getByRole('heading', { name: `${year + 1}, better together` }),
  ).toBeVisible();
  await expect(
    story.getByRole('button', { name: 'Invite a training partner' }),
  ).toHaveCount(0);
  await page.keyboard.press('ArrowLeft');
  await expect(
    // Save image where the browser cannot share files
    story.getByRole('button', { name: /^(Share my year|Save image)$/ }),
  ).toBeVisible();
  await expect(story.getByText('Supporter')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(story).toBeHidden();

  // Seen on the account: the announcement stays away, the sidebar keeps it
  await page.reload();
  const entry = page.locator('[data-year-review-entry="sidebar"]');
  await expect(entry).toBeVisible();
  // The announcement would come up 1.2 s after the dashboard
  await page.waitForTimeout(2000);
  await expect(announcement).toBeHidden();
  await entry.click();
  await expect(story).toBeVisible();

  expect(problems).toEqual([]);
});

test('opens the story straight from the link of the Monday email', async ({
  page,
  request,
}) => {
  const { year, firstDaysAgo } = reviewYear();
  const athlete = await createAthlete(request, { firstName: 'Camille' });
  for (let i = 0; i < 10; i++) {
    await importRecentRun(request, athlete, 'RUNNING', firstDaysAgo + i, 30);
  }
  await fakeToday(page, `${year}-12-21T10:00:00`);
  await signIn(page, athlete);

  await page.goto('/dashboard/calendar?yearReview=1&utm_source=openathlete');
  const story = page.getByRole('dialog', {
    name: `${year} in review`,
    exact: true,
  });
  await expect(story).toBeVisible();
  // No announcement in between, and a reload does not open it again
  await expect(
    page.getByRole('dialog', { name: `Your ${year} in review is here` }),
  ).toHaveCount(0);
  await expect(page).not.toHaveURL(/yearReview/);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Calendar' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(story).toBeHidden();
});

test('hides the year review outside its season', async ({ page, request }) => {
  const athlete = await createAthlete(request);
  for (let i = 0; i < 10; i++) {
    await importRecentRun(request, athlete, 'RUNNING', i + 1, 30);
  }
  await fakeToday(page, `${new Date().getUTCFullYear()}-06-15T10:00:00`);
  await signIn(page, athlete);

  await page.goto('/dashboard');
  await expect(page.getByRole('link', { name: 'Calendar' })).toBeVisible();
  await page.waitForLoadState('networkidle');

  await expect(page.locator('[data-year-review-entry]')).toHaveCount(0);
});
