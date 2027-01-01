import { type APIRequestContext, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { type TestUser, apiHeaders, createAthlete } from '../../support/api';
import { API_URL } from '../../support/env';

const TCX = readFileSync(
  path.join(import.meta.dirname, '../../fixtures/synthetic-run.tcx'),
);

/** Lets a phone in, as the iOS app does while signed in */
async function allowPhone(request: APIRequestContext, user: TestUser) {
  const response = await request.post(`${API_URL}/device-access`, {
    headers: apiHeaders(undefined, user.accessToken),
    data: { deviceId: randomUUID(), name: 'iPhone' },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as { mcpGrantId: number; token: string };
}

const sendWorkout = (request: APIRequestContext, token?: string) =>
  request.post(`${API_URL}/activity-import/apple-health`, {
    headers: apiHeaders(undefined, token),
    multipart: {
      file: {
        name: 'workout.tcx',
        mimeType: 'application/vnd.garmin.tcx+xml',
        buffer: TCX,
      },
      name: 'Morning run',
      sport: 'RUNNING',
      workoutId: randomUUID(),
    },
  });

const sendMetrics = (request: APIRequestContext, token?: string) =>
  request.post(`${API_URL}/metric/apple-health`, {
    headers: apiHeaders(undefined, token),
    data: {
      metrics: [{ type: 'DAILY_STEPS', date: '2026-05-03', value: 8000 }],
    },
  });

test('a phone sends Apple Health data with its own token, and nothing else', async ({
  request,
}) => {
  const athlete = await createAthlete(request);
  const { token } = await allowPhone(request, athlete);

  const workout = await sendWorkout(request, token);
  expect(workout.status(), await workout.text()).toBe(201);
  const metrics = await sendMetrics(request, token);
  expect(metrics.status(), await metrics.text()).toBe(201);
  expect(await metrics.json()).toEqual({ saved: 1 });

  // The data is the athlete's own
  const { eventId } = (await workout.json()) as { eventId: number };
  const event = await request.get(`${API_URL}/event/${eventId}`, {
    headers: apiHeaders(undefined, athlete.accessToken),
  });
  expect(event.status()).toBe(200);

  // Every other route refuses the token: reading, writing, the other
  // imports, the agents' endpoint, and the devices themselves
  const headers = {
    ...apiHeaders(undefined, token),
    Accept: 'application/json, text/event-stream',
  };
  for (const [method, url, data] of [
    ['GET', '/user/me'],
    ['GET', '/event'],
    ['GET', `/event/${eventId}`],
    ['DELETE', `/event/${eventId}`],
    ['GET', '/metric'],
    ['POST', '/metric', { type: 'WEIGHT', date: '2026-05-03', value: 70 }],
    ['POST', '/activity-import/fit'],
    ['POST', '/activity-import/gpx'],
    ['POST', '/activity-import/tcx'],
    ['POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }],
    ['GET', '/mcp/connections'],
    ['GET', '/device-access'],
    ['POST', '/device-access', { deviceId: randomUUID(), name: 'Another' }],
  ] as const) {
    const response = await request.fetch(`${API_URL}${url}`, {
      method,
      headers,
      data,
    });
    expect(response.status(), `${method} ${url}`).toBe(401);
  }
});

test('the Apple Health routes refuse every other token', async ({
  request,
}) => {
  const athlete = await createAthlete(request);
  const created = await request.post(`${API_URL}/mcp/tokens`, {
    headers: apiHeaders(undefined, athlete.accessToken),
    data: { name: 'Script', scopes: ['read', 'write'], expiresInDays: 30 },
  });
  expect(created.status()).toBe(201);
  const { token: personal } = await created.json();

  for (const send of [sendWorkout, sendMetrics]) {
    expect((await send(request)).status()).toBe(401);
    expect((await send(request, personal)).status()).toBe(401);
    const unknown = await send(request, 'oa_at_unknown');
    expect(unknown.status()).toBe(401);
    expect(unknown.headers()['www-authenticate']).toBe(
      'Bearer scope="health:write", error="invalid_token"',
    );
    // The app's own session still works
    expect((await send(request, athlete.accessToken)).status()).toBe(201);
  }
});

test('a phone keeps its access until the user removes it', async ({
  request,
}) => {
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  const phone = await allowPhone(request, athlete);

  const renewed = await request.post(
    `${API_URL}/device-access/${phone.mcpGrantId}/renew`,
    { headers },
  );
  expect(renewed.status(), await renewed.text()).toBe(201);
  const { token } = await renewed.json();
  expect((await sendMetrics(request, phone.token)).status()).toBe(201);
  expect((await sendMetrics(request, token)).status()).toBe(201);
  // The new token arrived: the previous one is over
  expect((await sendMetrics(request, phone.token)).status()).toBe(401);

  const list = await request.get(`${API_URL}/device-access`, { headers });
  expect(await list.json()).toMatchObject([
    { mcpGrantId: phone.mcpGrantId, name: 'iPhone' },
  ]);
  const agents = await request.get(`${API_URL}/mcp/connections`, { headers });
  expect(await agents.json()).toEqual([]);

  const removed = await request.delete(
    `${API_URL}/device-access/${phone.mcpGrantId}`,
    { headers },
  );
  expect(removed.status()).toBe(204);
  expect((await sendMetrics(request, token)).status()).toBe(401);
  const again = await request.post(
    `${API_URL}/device-access/${phone.mcpGrantId}/renew`,
    { headers },
  );
  expect(again.status()).toBe(404);
});
