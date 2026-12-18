import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

test('downloads athlete power zones as compact intervals without changing the workout', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  const profile = await request.get(`${API_URL}/athlete/me`, { headers });
  expect(profile.status(), await profile.text()).toBe(200);
  const { athleteId } = (await profile.json()) as { athleteId: number };
  const date = new Date().toISOString().slice(0, 10);
  const metric = await request.post(`${API_URL}/metric`, {
    headers,
    data: { athleteId, type: 'FTP_CYCLING', date, value: 200 },
  });
  expect(metric.status(), await metric.text()).toBe(201);
  const zone = async (name: string, min: number, max: number) => {
    const response = await request.post(`${API_URL}/training-zone`, {
      headers,
      data: {
        athleteId,
        name,
        type: 'POWER',
        min,
        max,
        color: '#4488ff',
        sports: ['VIRTUAL_RIDE'],
      },
    });
    expect(response.status(), await response.text()).toBe(201);
    return (await response.json()) as { trainingZoneId: number };
  };
  const on = await zone('Tempo', 150, 200);
  const off = await zone('Recovery', 40, 80);
  const block = (
    stepType: string,
    durationValue: number,
    zoneId: number,
    notes: string,
  ) => ({
    stepType,
    durationType: 'TIME',
    durationValue,
    notes,
    targets: [{ targetType: 'ZONE', targetValue: zoneId }],
  });
  const created = await request.post(`${API_URL}/event`, {
    headers,
    data: {
      type: 'TRAINING',
      name: 'ZWO power zone intervals',
      description: 'Export regression',
      objectives: ['ENDURANCE', 'CLIMBING'],
      athleteId,
      sport: 'VIRTUAL_RIDE',
      startDate: `${date}T12:00:00Z`,
      endDate: `${date}T12:04:30Z`,
      workout: {
        steps: [
          {
            stepType: 'REPEAT',
            durationType: 'OPEN',
            repeatBlock: {
              repetitions: 3,
              childSteps: [
                block('INTERVAL_ACTIVE', 60, on.trainingZoneId, 'Keep steady'),
                block('INTERVAL_REST', 30, off.trainingZoneId, 'Relax'),
              ],
            },
          },
        ],
      },
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const saved = (await created.json()) as { eventId: number };
  const original = (await (
    await request.get(`${API_URL}/event/${saved.eventId}`, { headers })
  ).json()) as { workout: unknown };
  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/calendar');
  await page.getByRole('button', { name: /ZWO power zone intervals/ }).click();
  await page.locator('[data-workout-zwo-open]').click();
  const button = page.locator('[data-workout-zwo-download]');
  await expect(button).toBeEnabled();
  const downloaded = page.waitForEvent('download');
  await button.click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toMatch(
    /\d{4}-\d{2}-\d{2}-ZWO-power-zone-intervals\.zwo$/,
  );
  const xml = await readFile((await download.path())!, 'utf8');
  expect(xml).toContain(
    '<tags><tag name="Endurance"/><tag name="Climbing"/></tags>',
  );
  expect(xml).toContain(
    '<IntervalsT Repeat="3" OnDuration="60" OffDuration="30" OnPower="0.875" OffPower="0.3"',
  );
  const cues = await page.evaluate((text) => {
    const document = new DOMParser().parseFromString(text, 'application/xml');
    if (document.querySelector('parsererror')) throw new Error('Malformed ZWO');
    return [...document.querySelectorAll('textevent')].map((cue) =>
      cue.getAttribute('timeoffset'),
    );
  }, xml);
  expect(cues).toEqual(['0', '60', '90', '150', '180', '240']);
  const after = (await (
    await request.get(`${API_URL}/event/${saved.eventId}`, { headers })
  ).json()) as { workout: unknown };
  expect(after.workout).toEqual(original.workout);
  expect(problems).toEqual([]);
});
