import { type APIRequestContext, expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

// A fresh user: the shared athlete must not get AI keys
test.use({ storageState: { cookies: [], origins: [] } });

/** The athlete's own AI: the fake provider, allowed to read their data */
async function setUpAi(
  request: APIRequestContext,
  headers: Record<string, string>,
) {
  const credential = await request.post(`${API_URL}/ai/credentials`, {
    headers,
    data: {
      provider: 'custom',
      apiKey: 'e2e-secret-key-1234',
      baseUrl: 'http://fake-llm:8080/v1',
    },
  });
  expect(credential.status(), await credential.text()).toBe(201);
  const { aiCredentialId } = (await credential.json()) as {
    aiCredentialId: number;
  };
  const models = await request.put(`${API_URL}/ai/models`, {
    headers,
    data: {
      preferences: [{ task: 'DEFAULT', aiCredentialId, modelId: 'fake-coach' }],
    },
  });
  expect(models.ok(), await models.text()).toBe(true);
  const consent = await request.post(`${API_URL}/ai/consent`, { headers });
  expect(consent.status(), await consent.text()).toBe(200);
}

test('explains a planned session, written by the worker and kept', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  await setUpAi(request, headers);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);

  const start = new Date();
  start.setHours(start.getHours() + 1);
  const created = await request.post(`${API_URL}/event`, {
    headers,
    data: {
      type: 'TRAINING',
      name: 'Easy hour',
      sport: 'RUNNING',
      description: 'Easy, in zone 2',
      goalDuration: 3600,
      startDate: start.toISOString(),
      endDate: new Date(start.getTime() + 3600_000).toISOString(),
    },
  });
  expect(created.status(), await created.text()).toBe(201);

  await page.goto('/dashboard/calendar?view=week');
  await page.getByText('Easy hour').first().click();
  const card = page.locator('[data-ai-insight="ai-session-explanation"]');
  await expect(card).toContainText('Why this session?');
  // Without Stripe: no lock, no early access, no Supporter mention
  await expect(card.locator('[data-supporter-lock]')).toHaveCount(0);
  await expect(card.locator('[data-early-access]')).toHaveCount(0);

  // The help says what is read and what is never done
  await card.getByRole('button', { name: 'How does it work?' }).click();
  await expect(page.getByText('What the AI reads')).toBeVisible();
  await expect(
    page.getByText('It does not change the session.', { exact: false }),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  await card.getByRole('button', { name: 'Explain this session' }).click();
  await expect(card.locator('[data-ai-insight-result]')).toContainText(
    'An easy run to build endurance between two harder days.',
  );
  await expect(card).toContainText('Mistakes to avoid');
  await expect(card).toContainText('Written by an AI: it can be wrong.');

  // Kept: it is there again without asking
  await page.reload();
  await page.getByText('Easy hour').first().click();
  await expect(
    page.locator(
      '[data-ai-insight="ai-session-explanation"] [data-ai-insight-result]',
    ),
  ).toContainText('You can talk in full sentences');
  expect(problems).toEqual([]);
});

test('imports a pasted plan after the user checked it', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  await setUpAi(request, headers);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);

  await page.goto('/dashboard/calendar');
  await page.locator('[data-calendar-day]').first().click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Import a plan (text or photo)' })
    .click();
  const dialog = page.locator('[data-plan-import]');

  // Nothing to read is refused before any AI call
  await dialog.locator('[data-plan-import-submit]').click();
  await expect(
    dialog.getByText('Paste a plan or add a picture.'),
  ).toBeVisible();

  await dialog
    .getByLabel('The plan, as text')
    .fill('Monday: 45 min easy. Wednesday: tempo run.');
  await dialog.locator('[data-plan-import-submit]').click();

  const review = dialog.locator('[data-plan-import-review]');
  await expect(review).toContainText('Easy endurance run');
  await expect(review).toContainText('Tempo run');
  await expect(review).toContainText(
    'Wednesday had no duration: 45 minutes assumed',
  );
  // Nothing is in the calendar until the user adds it
  const planned = async () => {
    const range = `startDate=${new Date(Date.now() - 60 * 86400_000).toISOString()}&endDate=${new Date(Date.now() + 60 * 86400_000).toISOString()}`;
    const events = (await (
      await request.get(`${API_URL}/event?${range}`, { headers })
    ).json()) as { name: string }[];
    return events.map((event) => event.name);
  };
  expect(await planned()).toEqual([]);

  // The user keeps one of the two
  await review.getByRole('checkbox').nth(1).click();
  await dialog.locator('[data-plan-import-add]').click();
  await expect(
    page.getByText('Sessions added to the calendar: 1'),
  ).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(await planned()).toEqual(['Easy endurance run']);
  expect(problems).toEqual([]);
});

test('an AI feature without a key leads to the AI settings', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);

  await page.goto('/dashboard/calendar');
  const review = page.locator('[data-ai-insight="ai-weekly-review"]');
  await review.getByRole('button', { name: 'Review my week' }).click();
  await expect(page.getByRole('dialog', { name: 'Set up AI' })).toBeVisible();
});
