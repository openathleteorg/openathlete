import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { BILLING_API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

// The instance with billing stands for the hosted one: it sets
// COACH_SEARCH_NOTIFY_EMAIL but has no email transport, so the request is
// saved and no email leaves the stack

test('an athlete without a coach asks for one, then updates the request', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  await page.goto('/dashboard/settings?tab=coaches');

  const section = page.locator('[data-coach-search]');
  await section
    .getByRole('button', { name: "I'm looking for a coach" })
    .click();
  const dialog = page.getByRole('dialog');
  // The athlete knows who reads the answers, and that they will be contacted
  await expect(dialog).toContainText(
    'your email address go to the OpenAthlete team',
  );

  const choose = async (field: string, option: string) => {
    await dialog.getByRole('combobox', { name: field }).click();
    await page.getByRole('option', { name: option }).click();
  };
  await choose('Sport', 'Trail running');
  await dialog.getByLabel('Your goal').fill('A first 50 km trail in June');
  // The app's language is the default one
  await expect(
    dialog.getByRole('combobox', { name: 'Coach language' }),
  ).toContainText('English');
  await choose('Coaching', 'In person');
  await dialog.getByLabel('City (optional)').fill('Annecy');
  await choose('Monthly budget', '€50 to €100');
  await dialog.getByRole('button', { name: 'Send my request' }).click();

  await expect(dialog).toHaveCount(0);
  await expect(section).toContainText('Request sent');

  const headers = apiHeaders(undefined, athlete.accessToken);
  const saved = await request.get(`${BILLING_API_URL}/coach-search`, {
    headers,
  });
  expect(await saved.json()).toMatchObject({
    sport: 'TRAIL_RUNNING',
    goal: 'A first 50 km trail in June',
    language: 'en',
    format: 'IN_PERSON',
    city: 'Annecy',
    budget: 'FROM_50_TO_100',
  });

  // Sending again replaces the request, prefilled with the last answers
  await section.getByRole('button', { name: 'Update my request' }).click();
  await expect(dialog.getByLabel('City (optional)')).toHaveValue('Annecy');
  await choose('Monthly budget', "I don't know yet");
  await dialog.getByRole('button', { name: 'Send my request' }).click();
  await expect(dialog).toHaveCount(0);
  expect(
    await (
      await request.get(`${BILLING_API_URL}/coach-search`, { headers })
    ).json(),
  ).toMatchObject({ budget: 'UNKNOWN', city: 'Annecy' });
});

test('an athlete without a coach finds the request from a new conversation', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/messages');

  await page
    .getByRole('button', { name: 'New conversation', exact: true })
    .filter({ visible: true })
    .click();
  const people = page.getByRole('dialog');
  await expect(people).toContainText('No one is available');
  await people.getByRole('link', { name: 'Looking for a coach?' }).click();

  // The form opens in the settings, where the request is kept
  await expect(page).toHaveURL(/tab=coaches/);
  const form = page.getByRole('dialog');
  await expect(
    form.getByRole('heading', { name: "I'm looking for a coach" }),
  ).toBeVisible();
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form).toHaveCount(0);
  await expect(page).not.toHaveURL(/coachSearch/);
  await expect(page.locator('[data-coach-search]')).toBeVisible();
  expect(problems).toEqual([]);
});
