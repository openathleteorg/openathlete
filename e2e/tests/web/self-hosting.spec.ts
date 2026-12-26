import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete, createUser } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL, WEB_URL } from '../../support/env';

// Without API_PUBLIC_URL, the web image proxies the API under /api
test('reaches the API through its own origin', async ({ page }) => {
  const apiCalls: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith(`${WEB_URL}/api/`)) {
      apiCalls.push(request.url());
    }
  });

  await page.goto('/dashboard/calendar');
  await page.waitForLoadState('networkidle');

  await expect(
    page.locator('meta[name="openathlete-api-base-url"]'),
  ).toHaveAttribute('content', '/api');
  expect(apiCalls.some((url) => url.endsWith('/api/user/me'))).toBe(true);
});

// Self-hosted instances must not report to the hosted instance's analytics,
// error monitoring or session recording: those are opt-in build variables.
test('makes no third-party request', async ({ page }) => {
  const allowed = [new URL(WEB_URL).origin];
  const thirdParty = new Set<string>();
  page.on('request', (request) => {
    const { origin, protocol } = new URL(request.url());
    if (protocol.startsWith('http') && !allowed.includes(origin)) {
      thirdParty.add(origin);
    }
  });

  await page.goto('/dashboard/calendar');
  await page.waitForLoadState('networkidle');
  await page.goto('/dashboard/statistics');
  await page.waitForLoadState('networkidle');

  expect([...thirdParty]).toEqual([]);
});

// A bare instance has no Google sign-in, email or device connector: the app
// must not offer what would only fail. Single sign-on is the E2E stack's
// fake-oidc provider.
test('hides what the instance has not set up', async ({ page, request }) => {
  const instance = await request.get(`${API_URL}/instance`);
  expect(await instance.json()).toEqual({
    googleSignIn: false,
    garminPersonalApi: false,
    email: false,
    personalEmails: false,
    // COROS is the one connector that needs no setup
    providers: ['COROS'],
    signup: 'open',
    oidc: { name: 'Fake IdP' },
    // No S3 bucket: no images in notes and messages
    images: false,
    // Needs nothing from the instance: the iOS app reads Apple Health
    appleHealth: true,
    // Asks the hosted instance's team for a coach: never on a bare instance
    coachSearch: false,
    // Same for the offer to move a coach's team over
    migrationHelp: false,
  });

  await page.goto('/dashboard/settings?tab=connectors');
  await expect(page.locator('[data-connectors-unavailable]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Connect' }).click();
  // COROS has one server per region: the account's owner tells which
  await expect(
    page.getByRole('heading', { name: 'Where is your COROS account?' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  // Files remain the way in
  await expect(page.locator('[data-import-fit-trigger]')).toBeVisible();
});

for (const importHistory of [true, false]) {
  test(`connects Concept2 ${importHistory ? 'with' : 'without'} recent history`, async ({
    page,
  }) => {
    let connected = false;
    let submitted: unknown;
    let importRequests = 0;
    await page.route('**/api/instance', async (route) => {
      const response = await route.fetch();
      const instance = await response.json();
      await route.fulfill({
        response,
        json: { ...instance, providers: [...instance.providers, 'CONCEPT2'] },
      });
    });
    await page.route('**/api/provider/connected', async (route) => {
      await route.fulfill({
        json: connected
          ? [
              {
                provider: 'CONCEPT2',
                status: 'active',
                connectedAt: new Date().toISOString(),
                importActivitiesEnabled: false,
                exportWorkoutsEnabled: false,
                importMetricsEnabled: false,
                excludedSports: [],
                importedActivities: 0,
                skippedBySportFilter: 0,
                fullImportRequestedAt: null,
                fullImportCompletedAt: null,
              },
            ]
          : [],
      });
    });
    await page.route('**/api/provider/concept2/uri', async (route) => {
      await route.fulfill({
        json: {
          uri: 'https://log.concept2.com/oauth/authorize?client_id=test',
        },
      });
    });
    await page.route(
      'https://log.concept2.com/oauth/authorize*',
      async (route) => {
        const state = new URL(route.request().url()).searchParams.get('state');
        await route.fulfill({
          status: 302,
          headers: {
            location: `${WEB_URL}/auth/callback/concept2?code=test-code&state=${state}`,
          },
        });
      },
    );
    await page.route('**/api/provider/concept2/token', async (route) => {
      submitted = route.request().postDataJSON();
      connected = true;
      await route.fulfill({ json: { provider: 'CONCEPT2', status: 'active' } });
    });
    await page.route('**/api/provider/concept2/preferences', async (route) => {
      await route.fulfill({ json: { success: true } });
    });
    await page.route('**/api/provider/concept2/import-all', async (route) => {
      importRequests++;
      await route.fulfill({ json: { success: true, queued: true } });
    });

    await page.goto('/dashboard/settings?tab=connectors');
    const row = page.locator('.min-h-14').filter({ hasText: 'Concept2' });
    await row.getByRole('button', { name: 'Connect' }).click();
    await page
      .getByRole('button', {
        name: importHistory
          ? 'Connect and import'
          : 'Connect without importing',
      })
      .click();
    await expect.poll(() => submitted).toEqual({ code: 'test-code' });
    if (importHistory) await expect.poll(() => importRequests).toBe(1);
    else expect(importRequests).toBe(0);
    await expect(
      page.getByText(
        'Connected; automatic sync requires a configured Concept2 webhook.',
      ),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Concept2 Sync options/ }),
    ).toBeVisible();
    await page.getByRole('button', { name: /Concept2 Sync options/ }).click();
    await expect(
      page.getByText('Import sessions', { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => localStorage.getItem('oauth_state_CONCEPT2')),
    ).toBeNull();
  });
}

test('rejects a Concept2 callback with the wrong state', async ({ page }) => {
  let tokenRequests = 0;
  await page.route('**/api/provider/concept2/token', async (route) => {
    tokenRequests++;
    await route.fulfill({ json: {} });
  });
  await page.goto('/dashboard/settings?tab=connectors');
  await page.evaluate(() =>
    localStorage.setItem('oauth_state_CONCEPT2', 'expected'),
  );
  await page.goto('/auth/callback/concept2?code=test-code&state=wrong');
  await expect(page.getByText('Invalid provider')).toBeVisible();
  expect(tokenRequests).toBe(0);
  expect(
    await page.evaluate(() => localStorage.getItem('oauth_state_CONCEPT2')),
  ).toBeNull();
});

test('keeps coach search requests on a bare instance', async ({ request }) => {
  const athlete = await createAthlete(request);
  const response = await request.put(`${API_URL}/coach-search`, {
    headers: apiHeaders(undefined, athlete.accessToken),
    data: {
      sport: 'RUNNING',
      goal: 'A first marathon',
      language: 'en',
      format: 'REMOTE',
      budget: 'UNKNOWN',
    },
  });
  expect(response.status()).toBe(503);
});

// The website's help button and the app's "do it with us" reach the hosted
// instance's team: a bare instance shows neither
test('offers no help with the move on a bare instance', async ({
  browser,
  request,
}) => {
  const coach = await createUser(request, ['COACH']);
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await signIn(page, coach);

  await page.goto('/dashboard/migration');
  await page.locator('[data-migration-source="TRAININGPEAKS"]').click();
  await expect(
    page.getByRole('heading', { name: /TrainingPeaks/ }),
  ).toBeVisible();
  await expect(page.locator('[data-migration-help-with-us]')).toHaveCount(0);
  await context.close();
});

test('signs in without a Google button on a bare instance', async ({
  browser,
}) => {
  const context = await browser.newContext({ storageState: undefined });
  const page = await context.newPage();
  await page.goto('/auth/login');
  await expect(page.locator('input[name="email"]')).toBeVisible();
  await expect(page.getByText('Google')).toHaveCount(0);
  await context.close();
});

test('explains how to reset a password without email', async ({ browser }) => {
  const context = await browser.newContext({ storageState: undefined });
  const page = await context.newPage();
  await page.goto('/auth/password-reset-request');

  // The link goes to the server logs: the administrator passes it on
  await expect(page.locator('[data-reset-without-email]')).toBeVisible();
  await page.locator('input[name="email"]').fill('someone@example.com');
  await page.getByRole('button', { name: 'Request a reset link' }).click();
  await expect(page.getByText('Ask the instance administrator')).toBeVisible();
  await context.close();
});
