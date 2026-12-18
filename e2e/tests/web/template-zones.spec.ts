import {
  type APIRequestContext,
  type Page,
  expect,
  test,
} from '@playwright/test';

import {
  type TestUser,
  apiHeaders,
  createAthlete,
  linkCoach,
} from '../../support/api';
import { pageAs, signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

const headers = (user: TestUser) => apiHeaders(undefined, user.accessToken);

const TEMPLATE = 'Aerobic run';

interface Zone {
  trainingZoneId: number;
  name: string;
  type: string;
  color: string;
  values: { min: number; max: number; sports: string[] }[];
}

async function athleteIdOf(request: APIRequestContext, user: TestUser) {
  const me = await request.get(`${API_URL}/athlete/me`, {
    headers: headers(user),
  });
  expect(me.status(), await me.text()).toBe(200);
  return ((await me.json()) as { athleteId: number }).athleteId;
}

/** Sign-up gives every athlete heart-rate zones named "Zone 1" to "Zone 5" */
async function zone2Of(request: APIRequestContext, user: TestUser) {
  const athleteId = await athleteIdOf(request, user);
  const response = await request.get(
    `${API_URL}/training-zone/athlete/${athleteId}`,
    { headers: headers(user) },
  );
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as Zone[]).find(
    (zone) => zone.type === 'HEARTRATE' && zone.name === 'Zone 2',
  )!;
}

async function updateZone2(
  request: APIRequestContext,
  user: TestUser,
  change: { name?: string; min?: number; max?: number },
) {
  const zone = await zone2Of(request, user);
  const [value] = zone.values;
  const response = await request.patch(
    `${API_URL}/training-zone/${zone.trainingZoneId}`,
    {
      headers: headers(user),
      data: {
        name: change.name ?? zone.name,
        type: zone.type,
        color: zone.color,
        min: change.min ?? value.min,
        max: change.max ?? value.max,
        sports: value.sports,
      },
    },
  );
  expect(response.status(), await response.text()).toBe(200);
}

/** A template of the coach's library: one step in the coach's own Zone 2 */
async function zone2Template(request: APIRequestContext, coach: TestUser) {
  const zone = await zone2Of(request, coach);
  const start = new Date(Date.now() + 3 * 86400_000);
  const session = await request.post(`${API_URL}/event`, {
    headers: headers(coach),
    data: {
      type: 'TRAINING',
      name: TEMPLATE,
      sport: 'RUNNING',
      description: '',
      goalDuration: 3600,
      startDate: start.toISOString(),
      endDate: new Date(start.getTime() + 3600_000).toISOString(),
      workout: {
        steps: [
          {
            stepType: 'STEADY',
            durationType: 'TIME',
            durationValue: 3600,
            targets: [
              {
                targetType: 'ZONE',
                targetValue: zone.trainingZoneId,
                zoneReference: { type: 'HEARTRATE', name: 'Zone 2' },
              },
            ],
          },
        ],
      },
    },
  });
  expect(session.status(), await session.text()).toBe(201);
  const { eventId } = (await session.json()) as { eventId: number };
  const template = await request.post(`${API_URL}/event-template`, {
    headers: headers(coach),
    data: { eventId },
  });
  expect(template.status(), await template.text()).toBe(201);
}

async function sessionsOf(request: APIRequestContext, athlete: TestUser) {
  const response = await request.get(
    `${API_URL}/event?startDate=${new Date(Date.now() - 2 * 86400_000).toISOString()}&endDate=${new Date(Date.now() + 30 * 86400_000).toISOString()}`,
    { headers: headers(athlete) },
  );
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as { name: string }[]).map((e) => e.name);
}

/** The bounds of the zone the session's target badge shows to its athlete */
async function expectZoneBadge(page: Page, min: number, max: number) {
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/calendar');
  await page.locator('.calendar-event', { hasText: TEMPLATE }).click();
  const badge = page
    .locator('[data-event-details] [data-target-type="ZONE"]')
    .first();
  await expect(badge).toHaveAttribute('data-zone-min', String(min));
  await expect(badge).toHaveAttribute('data-zone-max', String(max));
  await expect(badge).toContainText('Zone 2');
  expect(problems).toEqual([]);
}

test("a template's zone target takes each athlete's own zone of that name", async ({
  browser,
  page,
  request,
}) => {
  const coach = await createAthlete(request, {
    roles: ['ATHLETE', 'COACH'],
    firstName: 'Olga',
  });
  const [ana, ben, cleo] = [
    await createAthlete(request, { firstName: 'Ana' }),
    await createAthlete(request, { firstName: 'Ben' }),
    await createAthlete(request, { firstName: 'Cleo' }),
  ];
  for (const athlete of [ana, ben, cleo]) {
    await linkCoach(request, coach, athlete);
  }
  await updateZone2(request, ana, { min: 120, max: 140 });
  await updateZone2(request, ben, { min: 150, max: 170 });
  await updateZone2(request, cleo, { name: 'Endurance' });
  await zone2Template(request, coach);

  await signIn(page, coach);
  let problems = trackPageProblems(page);
  await page.goto('/dashboard/calendar');
  await page.getByRole('button', { name: 'Template Library' }).click();
  await page.locator(`[data-template="${TEMPLATE}"]`).hover();
  await page.locator('[data-template-plan-for-athletes]').click();
  const dialog = page.locator('[data-plan-for-athletes]');
  const today = new Date().toLocaleDateString('en-CA', {
    timeZone: 'America/New_York',
  });
  await dialog.getByLabel('First day').fill(today);
  await dialog.getByLabel('Start time').fill('12:00');
  for (const name of [/^Ana/, /^Ben/, /^Cleo/]) {
    await dialog.getByRole('checkbox', { name }).click();
  }
  await dialog.getByRole('button', { name: 'Review' }).click();
  await dialog.getByRole('button', { name: 'Plan for 3 athlete(s)' }).click();

  // Cleo has no zone named Zone 2: the whole plan is refused
  const missing = dialog.locator('[data-missing-targets]');
  await expect(missing).toContainText('Cleo');
  await expect(missing).toContainText('Zone 2');
  await expect(missing).not.toContainText('Ana');
  await expect(missing).not.toContainText('Ben');
  expect(problems).toHaveLength(1);
  expect(problems[0]).toMatch(/^HTTP 422 POST .*\/event\/plan-for-athletes$/);
  for (const athlete of [ana, ben, cleo]) {
    expect(await sessionsOf(request, athlete)).toEqual([]);
  }

  problems = trackPageProblems(page);
  await dialog.getByRole('button', { name: 'Back' }).click();
  await dialog.getByRole('checkbox', { name: /^Cleo/ }).click();
  await expect(dialog.getByText('Athletes selected: 2')).toBeVisible();
  await dialog.getByRole('button', { name: 'Review' }).click();
  await dialog.getByRole('button', { name: 'Plan for 2 athlete(s)' }).click();
  await expect(page.getByText('Planned for 2 athlete(s)')).toBeVisible();
  expect(problems).toEqual([]);

  await expect.poll(() => sessionsOf(request, ana)).toEqual([TEMPLATE]);
  await expect.poll(() => sessionsOf(request, ben)).toEqual([TEMPLATE]);
  expect(await sessionsOf(request, cleo)).toEqual([]);

  await expectZoneBadge(await pageAs(browser, ana), 120, 140);
  await expectZoneBadge(await pageAs(browser, ben), 150, 170);
});
