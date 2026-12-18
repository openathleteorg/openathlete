import { expect, test } from '@playwright/test';

import { importRecentRun } from '../../support/activities';
import { createAthlete } from '../../support/api';
import { setPlan } from '../../support/billing';
import { signIn } from '../../support/browser';
import { fakeToday, reviewYear } from '../../support/year-review';

// The instance with billing: the year review ends with one more slide for
// whoever is not a Supporter, on desktop and on a phone

async function openStory(
  page: Parameters<typeof signIn>[0],
  request: Parameters<typeof createAthlete>[0],
  plan: 'free' | 'supporter',
) {
  const { year, firstDaysAgo } = reviewYear();
  const athlete = await createAthlete(request, { firstName: 'Camille' });
  for (let i = 0; i < 10; i++) {
    await importRecentRun(request, athlete, 'RUNNING', firstDaysAgo + i, 30);
  }
  if (plan === 'supporter') setPlan(athlete.email, 'supporter');
  await fakeToday(page, `${year}-12-20T10:00:00`);
  await signIn(page, athlete);
  await page.goto('/dashboard');
  await page
    .getByRole('dialog', { name: `Your ${year} in review is here` })
    .getByRole('button', { name: 'See my year' })
    .click();
  const story = page.getByRole('dialog', { name: `${year} in review` });
  await expect(story).toBeVisible();
  // To the last slide, by the keyboard: a phone has no button for it, and
  // the story has at most a dozen slides
  for (let i = 0; i < 14; i++) await page.keyboard.press('ArrowRight');
  return { story, year };
}

test('the year review of a free account ends by asking, and leads to the offer', async ({
  page,
  request,
}) => {
  const { story, year } = await openStory(page, request, 'free');

  await expect(
    story.getByRole('heading', {
      name: 'Your year, made possible by its Supporters',
    }),
  ).toBeVisible();
  await expect(
    story.getByText(`Help it stay independent in ${year + 1}`),
  ).toBeVisible();
  // The card to share comes before: this one is not shared
  await expect(
    // Save image where the browser cannot share files
    story.getByRole('button', { name: /^(Share my year|Save image)$/ }),
  ).toHaveCount(0);

  await story.getByRole('button', { name: 'Become a Supporter' }).click();
  await expect(story).toBeHidden();
  await expect(page).toHaveURL(/tab=subscription&source=year_review_slide/);
});

test('the year review of a Supporter ends on inviting a coach, after the card to share', async ({
  page,
  request,
}) => {
  const { story } = await openStory(page, request, 'supporter');

  await expect(story.getByText('made possible by its Supporters')).toHaveCount(
    0,
  );
  await page.keyboard.press('ArrowLeft');
  await expect(
    // Save image where the browser cannot share files
    story.getByRole('button', { name: /^(Share my year|Save image)$/ }),
  ).toBeVisible();
  await page.keyboard.press('ArrowRight');

  // The coach invitation is the one of the settings, opened for them
  await story.getByRole('button', { name: 'Invite your coach' }).click();
  await expect(story).toBeHidden();
  await expect(page).toHaveURL(/tab=coaches&invite=coach/);
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: 'Invite a coach' }),
  ).toBeVisible();
});
