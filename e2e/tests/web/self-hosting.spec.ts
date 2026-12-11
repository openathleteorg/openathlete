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
