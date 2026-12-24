import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

// The instance advertises Personal API through a mocked response in these
// tests, while the real connector is disabled in the E2E stack.
test.beforeEach(async ({ page }) => {
  await page.route('**/api/provider/garmin-personal/incidents?*', (route) =>
    route.fulfill({ json: { incidents: [], total: 0, pageSize: 25 } }),
  );
});

for (const terminal of ['completed', 'failed'] as const) {
  for (const initial of ['queued', 'running'] as const) {
    test(`locks Personal API preferences while ${initial} and unlocks after ${terminal}`, async ({
      page,
    }) => {
      let status: 'queued' | 'running' | 'completed' | 'failed' = initial;
      let preferenceWrites = 0;
      let preferences = { activities: true, automatic: false };
      // Exercise the web flow without Garmin credentials or external requests.
      await page.route('**/api/instance', async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          json: { ...(await response.json()), garminPersonalApi: true },
        });
      });
      await page.route('**/api/provider/garmin-personal', async (route) => {
        if (route.request().method() === 'PATCH') {
          preferenceWrites++;
          preferences = route.request().postDataJSON();
        }
        const body = {
          connected: true,
          preferences,
          status,
          error: status === 'failed' ? 'unavailable' : null,
          activeUntil: ['queued', 'running'].includes(status)
            ? new Date(Date.now() + 60000).toISOString()
            : null,
          lastSyncedAt: null,
          result:
            status === 'completed'
              ? {
                  imported: 0,
                  matched: 0,
                  skipped: 1,
                  failed: 0,
                  needsReview: 0,
                  pending: 0,
                  truncated: false,
                }
              : null,
        };
        await route.fulfill({ json: body });
      });
      if (terminal === 'failed')
        await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/dashboard/settings?tab=connectors');
      const activities = page.locator('#garmin-personal-activities');
      const automatic = page.locator('#garmin-personal-automatic');
      await expect(activities).toBeDisabled();
      await expect(automatic).toBeDisabled();
      await expect(
        page.getByText(
          'Preferences cannot be changed while an import is queued or running.',
        ),
      ).toBeVisible();
      await activities.evaluate((element: HTMLButtonElement) =>
        element.click(),
      );
      expect(preferenceWrites).toBe(0);
      await expect(
        page.getByRole('button', {
          name: 'Remove key and disconnect',
          exact: true,
        }),
      ).toBeEnabled();
      status = terminal;
      await expect(activities).toBeEnabled({ timeout: 10000 });
      await expect(automatic).toBeEnabled();
      if (terminal === 'completed') {
        await expect(
          page.getByText('Unsupported files skipped: 1.', { exact: false }),
        ).toBeVisible();
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await automatic.click();
      await expect.poll(() => preferenceWrites).toBe(1);
      await expect(automatic).toBeChecked();
      expect(preferences).toEqual({ activities: true, automatic: true });
    });
  }
}

test('imports historical wellness independently with the activity date range and shows daily tasks', async ({
  page,
}) => {
  const problems = trackPageProblems(page);
  const writes: { source: string; range: unknown }[] = [];
  let queued = false;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/instance', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), garminPersonalApi: true },
    });
  });
  await page.route('**/api/provider/garmin-personal', (route) =>
    route.fulfill({
      json: {
        connected: true,
        preferences: { activities: true, metrics: true, automatic: false },
        status: 'idle',
        error: null,
        result: null,
        lastSyncedAt: null,
      },
    }),
  );
  await page.route('**/api/provider/garmin-personal/sync', async (route) => {
    writes.push({
      source: 'activities',
      range: route.request().postDataJSON(),
    });
    await route.fulfill({ status: 202, json: { queued: true } });
  });
  await page.route(
    '**/api/provider/garmin-personal/metrics/sync',
    async (route) => {
      writes.push({ source: 'metrics', range: route.request().postDataJSON() });
      queued = true;
      await route.fulfill({ status: 202, json: { queued: true } });
    },
  );
  await page.route('**/api/provider/garmin-personal/metrics', (route) =>
    route.fulfill({
      json: {
        status: queued ? 'completed' : 'idle',
        startDate: queued ? '2020-01-01' : null,
        endDate: queued ? '2020-01-02' : null,
        days: queued ? 2 : 0,
        completed: queued ? 2 : 0,
        failed: 0,
        error: null,
        result: {
          imported: queued ? 12 : 0,
          updated: 0,
          preserved: 0,
          missing: 0,
          warnings: [],
        },
        tasks: queued
          ? ['2020-01-01', '2020-01-02'].map((date) => ({
              date,
              status: 'completed',
              error: null,
            }))
          : [],
      },
    }),
  );
  await page.route('**/api/provider/garmin-personal/incidents?*', (route) =>
    route.fulfill({
      json: {
        incidents: [
          {
            id: 1,
            externalId: '123',
            name: 'Synthetic ride',
            windowStart: '2020-01-01',
            windowEnd: '2020-01-02',
            stage: 'parse',
            reason: 'fit_invalid',
            occurrences: 1,
            firstSeenAt: '2020-01-03T00:00:00Z',
            lastSeenAt: '2020-01-03T00:00:00Z',
            resolvedAt: null,
          },
        ],
        total: 1,
        pageSize: 25,
      },
    }),
  );
  await page.goto('/dashboard/settings?tab=connectors');
  await expect(page.locator('#garmin-personal-metrics')).toBeChecked();
  await page
    .locator('summary')
    .filter({ hasText: 'Activity import incidents (1)' })
    .click();
  await expect(
    page.getByText('Synthetic ride', { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByText('FIT validation failed', { exact: false }),
  ).toBeVisible();
  await page.locator('#garmin-personal-start').fill('2020-01-01');
  await page.locator('#garmin-personal-end').fill('2020-01-02');
  await page
    .getByRole('button', { name: 'Import selected range', exact: true })
    .click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes).toEqual(
    ['activities', 'metrics'].map((source) => ({
      source,
      range: { startDate: '2020-01-01', endDate: '2020-01-02' },
    })),
  );
  await page.locator('summary').filter({ hasText: 'View daily tasks' }).click();
  await expect(page.getByText('Jan 1, 2020:', { exact: false })).toBeVisible();
  await expect(page.getByText('Jan 2, 2020:', { exact: false })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(problems).toEqual([]);
});

test.describe('background metrics cache refresh', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test('refreshes metrics after leaving Connectors without reloading the app', async ({
    page,
    request,
  }) => {
    const athlete = await createAthlete(request);
    const headers = apiHeaders(undefined, athlete.accessToken);
    const date = new Date().toISOString().slice(0, 10);
    const created = await request.post(`${API_URL}/metric`, {
      headers,
      data: { type: 'HRV_LAST_NIGHT_AVG', value: 60, date },
    });
    expect(created.ok()).toBe(true);
    const metric = await created.json();
    let phase: 'idle' | 'running' | 'completed' = 'idle';
    let statusReads = 0;
    await page.route('**/api/instance', async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: { ...(await response.json()), garminPersonalApi: true },
      });
    });
    await page.route('**/api/provider/garmin-personal', (route) =>
      route.fulfill({
        json: {
          connected: true,
          preferences: { activities: false, metrics: true, automatic: false },
          status: 'idle',
          error: null,
          result: null,
          lastSyncedAt: null,
        },
      }),
    );
    await page.route(
      '**/api/provider/garmin-personal/metrics/sync',
      async (route) => {
        phase = 'running';
        await route.fulfill({ status: 202, json: { queued: true } });
      },
    );
    await page.route(
      '**/api/provider/garmin-personal/metrics',
      async (route) => {
        statusReads++;
        await route.fulfill({
          json: {
            batchId: phase === 'idle' ? null : 'cache-test-batch',
            status: phase,
            recalculating: false,
            startDate: phase === 'idle' ? null : date,
            endDate: phase === 'idle' ? null : date,
            days: phase === 'idle' ? 0 : 1,
            completed: phase === 'completed' ? 1 : 0,
            failed: 0,
            error: null,
            result: {
              imported: phase === 'completed' ? 1 : 0,
              updated: 0,
              preserved: 0,
              missing: 0,
              warnings: [],
            },
            tasks: [],
          },
        });
      },
    );
    await signIn(page, athlete);
    const problems = trackPageProblems(page);
    await page.goto('/dashboard/metrics');
    const row = page.locator('[data-metric-row="HRV_LAST_NIGHT_AVG"]');
    await expect(row).toContainText('60');
    // Client-side navigation keeps the original metrics in the query cache.
    await page.getByRole('button').filter({ hasText: athlete.email }).click();
    await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
    await expect(page.locator('#garmin-personal-metrics')).toBeChecked();
    await page.locator('#garmin-personal-start').fill(date);
    await page.locator('#garmin-personal-end').fill(date);
    await page
      .getByRole('button', { name: 'Import selected range', exact: true })
      .click();
    await expect.poll(() => phase).toBe('running');
    await expect(page.locator('#garmin-personal-metrics')).toBeDisabled();
    await page.getByRole('link', { name: 'Metrics', exact: true }).click();
    await expect(page).toHaveURL(/dashboard\/metrics/);
    await expect(row).toContainText('60');
    const updated = await request.patch(
      `${API_URL}/metric/${metric.athleteMetricId}`,
      { headers, data: { value: 75 } },
    );
    expect(updated.ok()).toBe(true);
    const before = statusReads;
    phase = 'completed';
    await expect
      .poll(() => statusReads, { timeout: 10000 })
      .toBeGreaterThan(before);
    await expect(row).toContainText('75');
    expect(problems).toEqual([]);
  });
});
