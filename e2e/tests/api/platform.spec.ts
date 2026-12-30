import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { API_URL } from '../../support/env';

test('reports healthy', async ({ request }) => {
  const response = await request.get(`${API_URL}/health`);
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({ status: 'ok' });
});

test('sends security headers', async ({ request }) => {
  const response = await request.get(`${API_URL}/health`);
  const headers = response.headers();

  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['content-security-policy']).toContain("default-src 'self'");
  expect(headers['x-powered-by']).toBeUndefined();
});

test('serves the API reference', async ({ request }) => {
  const response = await request.get(`${API_URL}/docs`);
  expect(response.ok()).toBe(true);
  expect(await response.text()).toContain('swagger-ui');
});

test('refuses to connect a device service the instance has not set up', async ({
  request,
}) => {
  const athlete = await createAthlete(request);
  const response = await request.get(`${API_URL}/provider/strava/uri`, {
    headers: apiHeaders(undefined, athlete.accessToken),
  });
  expect(response.status()).toBe(503);
  expect(await response.text()).toContain('PROVIDER_NOT_CONFIGURED');
});

// Zod 3 validates every element of an array: oversized bodies and arrays
// stop before validation (GHSA-mrhx-c7xc-m3w5)
test('refuses oversized JSON bodies and arrays', async ({ request }) => {
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);

  const tooLarge = await request.post(`${API_URL}/event`, {
    headers,
    data: { padding: 'x'.repeat(1_100_000) },
  });
  expect(tooLarge.status()).toBe(413);

  const tooLong = await request.post(`${API_URL}/event`, {
    headers,
    data: { steps: new Array(10_001).fill(0) },
  });
  expect(tooLong.status()).toBe(413);
});

const GARMIN_WEBHOOK = `${API_URL}/provider/garmin/webhook/e2e-garmin-webhook-secret`;

// GHSA-9g8m-3434-chjh: Garmin signs nothing, the secret URL is the proof
test('refuses Garmin notifications without the secret', async ({ request }) => {
  const body = { deregistrations: [{ userId: 'any' }] };
  for (const url of [
    `${API_URL}/provider/garmin/webhook`,
    `${API_URL}/provider/garmin/webhook/deregistration`,
    `${API_URL}/provider/garmin/webhook/wrong-secret/deregistration`,
  ]) {
    const response = await request.post(url, { data: body });
    expect([401, 404]).toContain(response.status());
  }
  const accepted = await request.post(`${GARMIN_WEBHOOK}/deregistration`, {
    data: body,
  });
  expect(accepted.status()).toBe(200);
});

test('accepts only authenticated Concept2 notifications', async ({
  request,
}) => {
  const body = {
    data: { type: 'result-added', result: { id: 456, user_id: 123 } },
  };
  const base = `${API_URL}/provider/concept2/webhook`;
  expect((await request.post(`${base}/wrong`, { data: body })).status()).toBe(
    401,
  );
  const url = `${base}/e2e-concept2-webhook-secret`;
  expect((await request.post(url, { data: body })).status()).toBe(200);
  expect(
    (await request.post(url, { data: { type: 'result-added' } })).status(),
  ).toBe(400);
  expect(
    (await request.post(url, { data: { type: 'result-deleted' } })).status(),
  ).toBe(200);
});

test('accepts large Garmin notifications, as its review requires', async ({
  request,
}) => {
  const response = await request.post(GARMIN_WEBHOOK, {
    data: { activities: [], padding: 'x'.repeat(2_000_000) },
  });
  expect(response.status()).toBe(200);
});

test('accepts pushed Garmin activity details past the JSON limit', async ({
  request,
}) => {
  // Garmin's review sends activity details of up to 100 MB
  const body = JSON.stringify({
    activityDetails: [],
    padding: 'x'.repeat(15 * 1024 * 1024),
  });
  const response = await request.post(`${GARMIN_WEBHOOK}/activity-details`, {
    data: body,
    headers: { 'Content-Type': 'application/json' },
  });
  expect(response.status()).toBe(200);
});

// The website's quote form: off wherever nobody asked to receive it, so a
// self-hosted instance accepts no public mail-sending request
test('refuses Organisation quote requests the instance does not receive', async ({
  request,
}) => {
  const response = await request.post(`${API_URL}/organisation-quote`, {
    headers: apiHeaders(),
    data: { email: 'head@example.com', athletes: 420, coaches: 12 },
  });
  expect(response.status()).toBe(503);
});
