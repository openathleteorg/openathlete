import {
  type APIRequestContext,
  type Page,
  expect,
  test,
} from '@playwright/test';

import { createNewUser } from '../../support/api';
import { signIn } from '../../support/browser';
import { WEB_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

async function reachDevices(page: Page, request: APIRequestContext) {
  await signIn(page, await createNewUser(request));
  await page.goto('/dashboard/onboarding');
  await page.getByRole('button', { name: /^Train/ }).click();
  await page.getByRole('button', { name: 'Cycling', exact: true }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: /^Get better/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Connect your watch' }),
  ).toBeVisible();
}

for (const width of [1280, 390]) {
  test(`connects a personal Garmin key during onboarding at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let connected = false;
    let submitted: unknown;
    let releaseSave: () => void = () => {};
    const approved = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    await page.route('**/api/instance', async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: {
          ...(await response.json()),
          providers: [],
          garminPersonalApi: true,
        },
      });
    });
    await page.route('**/api/provider/garmin-personal', async (route) => {
      if (route.request().method() === 'POST') {
        submitted = route.request().postDataJSON();
        await approved;
        connected = true;
      }
      await route.fulfill({
        json: {
          connected,
          preferences: {
            activities: connected,
            metrics: false,
            automatic: false,
          },
          status: connected ? 'idle' : 'disconnected',
          error: null,
          lastSyncedAt: null,
          result: null,
        },
      });
    });
    const problems = trackPageProblems(page);
    await reachDevices(page, request);
    await expect(
      page.getByText(
        /then choose which data to sync in Settings → Connections/,
      ),
    ).toBeVisible();
    await page.getByRole('button', { name: /Garmin Connect/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Personal API key')).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath('personal-api-dialog.png'),
    });
    for (const id of ['activities', 'metrics', 'automatic']) {
      await expect(dialog.locator(`#garmin-personal-${id}`)).not.toBeChecked();
    }
    await dialog.locator('#garmin-personal-activities').click();
    await dialog.getByLabel('Personal API key').fill('synthetic-personal-key');
    await dialog.getByRole('button', { name: 'Save key' }).click();
    await expect
      .poll(() => submitted)
      .toEqual({
        apiKey: 'synthetic-personal-key',
        activities: true,
        metrics: false,
        automatic: false,
      });
    await expect(
      dialog.getByRole('button', { name: 'Save key' }),
    ).toBeDisabled();
    releaseSave();
    await expect(dialog).not.toBeVisible();
    await expect(
      page.getByText('Garmin is connected.', { exact: false }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Continue', exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      await page.evaluate(() => JSON.stringify(localStorage)),
    ).not.toContain('synthetic-personal-key');

    await page.reload();
    await expect(
      page.getByText('Garmin is connected.', { exact: false }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: '3 to 6 hours' }).click();
    await page.getByRole('button', { name: 'Reddit' }).click();
    await expect(
      page.getByRole('heading', { name: 'Your space is ready' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Connect a watch', exact: true }),
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Open my calendar' }).click();
    await expect(page).toHaveURL(/\/dashboard\/calendar/);
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard\/calendar/);
    expect(problems).toEqual([]);
  });
}

test('does not offer or query Personal API when the instance disables it', async ({
  page,
  request,
}) => {
  let personalQueries = 0;
  await page.route('**/api/instance', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        providers: [],
        garminPersonalApi: false,
      },
    });
  });
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/api/provider/garmin-personal')
      personalQueries++;
  });
  const problems = trackPageProblems(page);
  await reachDevices(page, request);
  await expect(
    page.getByRole('button', { name: /Garmin Connect/ }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: "I don't have a watch" }).click();
  await expect(
    page.getByRole('button', { name: '3 to 6 hours' }),
  ).toBeVisible();
  expect(personalQueries).toBe(0);
  expect(problems).toEqual([]);
});

test('keeps the official Garmin OAuth flow when the instance offers it', async ({
  page,
  request,
}) => {
  await page.route('**/api/instance', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        providers: ['GARMIN'],
        garminPersonalApi: true,
      },
    });
  });
  await page.route('**/api/provider/garmin-personal', (route) =>
    route.fulfill({
      json: {
        connected: false,
        preferences: { activities: false, metrics: false, automatic: false },
        status: 'disconnected',
        error: null,
        lastSyncedAt: null,
        result: null,
      },
    }),
  );
  await page.route('**/api/provider/garmin/uri', (route) =>
    route.fulfill({
      json: {
        uri: `${WEB_URL}/oauth-preview`,
        codeVerifier: 'synthetic-verifier',
      },
    }),
  );
  await page.route('**/oauth-preview', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<p>OAuth preview</p>' }),
  );
  const problems = trackPageProblems(page);
  await reachDevices(page, request);
  await page.getByRole('button', { name: /Garmin Connect/ }).click();
  await expect(page).toHaveURL(`${WEB_URL}/oauth-preview`);
  expect(problems).toEqual([]);
});
