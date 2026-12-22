import { expect, test } from '@playwright/test';

import { apiHeaders, createNewUser } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

/** A day about two months ahead, as the date field takes it */
function raceDay() {
  const day = new Date(Date.now() + 60 * 24 * 3600 * 1000);
  return day.toISOString().slice(0, 10);
}

test('an athlete answers in a few taps and finds their race on the calendar', async ({
  page,
  request,
}) => {
  const user = await createNewUser(request);
  await signIn(page, user);
  const problems = trackPageProblems(page);

  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/dashboard\/onboarding/);
  // The first step is told by its role buttons, not by the wording of its title
  await expect(page.getByRole('button', { name: /^Train/ })).toBeVisible();
  await page.getByRole('button', { name: /^Train/ }).click();

  await expect(
    page.getByRole('heading', { name: 'Which sports do you practise?' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Running', exact: true }).click();
  await page.getByRole('button', { name: 'Trail Running' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByRole('button', { name: /^Prepare a race/ }).click();
  await page.getByRole('button', { name: 'Marathon', exact: true }).click();
  await page.getByLabel('Race date').fill(raceDay());
  await page.getByRole('button', { name: 'Continue' }).click();

  // The test instance has no device connector: the step lets them through
  await expect(
    page.getByRole('heading', { name: 'Connect your watch' }),
  ).toBeVisible();
  await page.getByRole('button', { name: "I don't have a watch" }).click();

  await page.getByRole('button', { name: '3 to 6 hours' }).click();

  // Back keeps the answers, forward again
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(
    page.getByRole('button', { name: '3 to 6 hours' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '3 to 6 hours' }).click();

  await page.getByRole('button', { name: 'Reddit' }).click();

  await expect(
    page.getByRole('heading', { name: 'Your space is ready' }),
  ).toBeVisible();
  await expect(page.getByText('Marathon ·')).toBeVisible();

  const me = await request.get(`${API_URL}/user/me`, {
    headers: apiHeaders(undefined, user.accessToken),
  });
  expect(await me.json()).toMatchObject({
    onboardingCompleted: true,
    practicedSports: ['RUNNING', 'TRAIL_RUNNING'],
    trainingGoal: 'RACE',
    weeklyTrainingHours: 'FROM_3_TO_6',
    acquisitionSource: 'REDDIT',
  });

  await page.getByRole('button', { name: 'Open my calendar' }).click();
  await expect(page).toHaveURL(/\/dashboard\/calendar/);
  expect(problems).toEqual([]);
});

test('a coach gets a join link to share during the onboarding', async ({
  page,
  request,
}) => {
  const user = await createNewUser(request);
  await signIn(page, user);

  await page.goto('/dashboard/onboarding');
  await page.getByRole('button', { name: /^Coach athletes/ }).click();
  await page.getByRole('button', { name: '6 to 20' }).click();

  // A team: their tool and how they begin come before the invitation
  await page.getByRole('button', { name: 'TrainingPeaks' }).click();
  await expect(
    page.getByText('Your athletes keep their whole history and pay nothing.', {
      exact: false,
    }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: /^Try it first with 2 or 3 athletes/ })
    .click();

  await expect(
    page.getByRole('heading', { name: 'Invite your athletes' }),
  ).toBeVisible();
  await expect(page.getByText(/\/join\//)).toBeVisible();
  // A team: the whole list is pasted at once, as a spreadsheet gives it
  const stamp = Date.now();
  await page
    .getByLabel('Email addresses')
    .fill(`Ana;ana-${stamp}@example.com\nBen;ben-${stamp}@example.com`);
  await expect(page.getByText('Addresses to invite: 2')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();

  // The source is required; an AI assistant asks which one
  await expect(page.getByRole('button', { name: 'Skip' })).toHaveCount(0);
  await page.getByRole('button', { name: 'ChatGPT or another AI' }).click();
  await page.getByRole('button', { name: 'Claude' }).click();
  await expect(
    page.getByRole('heading', { name: 'Your coach space is ready' }),
  ).toBeVisible();

  const me = await request.get(`${API_URL}/user/me`, {
    headers: apiHeaders(undefined, user.accessToken),
  });
  expect(await me.json()).toMatchObject({
    onboardingCompleted: true,
    coachTeamSize: 'FROM_6_TO_20',
    acquisitionSource: 'AI_ASSISTANT',
  });
  const invitations = await request.get(
    `${API_URL}/athlete/invitations/athletes/sent`,
    { headers: apiHeaders(undefined, user.accessToken) },
  );
  expect(await invitations.json()).toHaveLength(2);

  // The invitations just left: the next ones come second, and an instance
  // that sells nothing says nothing of a plan
  await expect(
    page.getByRole('link', { name: 'Invite more athletes' }),
  ).toBeVisible();
  await expect(page.locator('[data-onboarding-coach-plan]')).toHaveCount(0);

  // The coach space opens on a demo athlete, added on its own, beside the
  // ways to bring the real ones
  await page
    .getByRole('link', { name: 'Explore the coach space with a demo athlete' })
    .click();
  await expect(page.locator('[data-demo-athlete-notice]')).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator('[data-coach-pending]')).toContainText(
    'Invitations without an answer: 2',
  );
});

test('a coach with a team opens the import on their tool', async ({
  page,
  request,
}) => {
  const user = await createNewUser(request);
  await signIn(page, user);

  await page.goto('/dashboard/onboarding');
  await page.getByRole('button', { name: /^Coach athletes/ }).click();
  await page.getByRole('button', { name: 'More than 20' }).click();
  await page.getByRole('button', { name: 'TrainingPeaks' }).click();
  await page.getByRole('button', { name: /^Import it myself/ }).click();
  // The import brings no athlete: the list can be pasted now, or later
  await expect(page.getByLabel('Email addresses')).toBeVisible();
  await page.getByRole('button', { name: 'Later' }).click();
  await page.getByRole('button', { name: 'Reddit' }).click();

  await page.getByRole('button', { name: 'Open the import' }).click();
  await expect(page).toHaveURL(
    /\/dashboard\/migration\?.*source=TRAININGPEAKS/,
  );
  await expect(
    page.getByRole('heading', { name: 'Get your export from TrainingPeaks' }),
  ).toBeVisible();
});
