import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { API_URL } from '../../support/env';

test('exports the account data as a JSON download', async ({ request }) => {
  const athlete = await createAthlete(request);

  const response = await request.get(`${API_URL}/user/me/export`, {
    headers: apiHeaders(undefined, athlete.accessToken),
  });

  expect(response.status()).toBe(200);
  expect(response.headers()['content-disposition']).toMatch(
    /attachment; filename="openathlete-export-\d{4}-\d{2}-\d{2}\.json"/,
  );
  const text = await response.text();
  const data = JSON.parse(text) as {
    format: string;
    user: { email: string };
    athlete: { metrics: unknown[] };
    events: unknown[];
  };
  expect(data.format).toBe('openathlete-export-v1');
  expect(data.user.email).toBe(athlete.email);
  expect(data.athlete.metrics.length).toBeGreaterThan(0);
  expect(text).not.toContain('"password"');
});

// This stack has no bucket, so no original file either
test('has no archive of original files without a bucket', async ({
  request,
}) => {
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  const url = `${API_URL}/user/me/export/original-files`;

  const summary = await request.get(`${url}/summary`, { headers });
  expect(await summary.json()).toEqual({ count: 0, size: 0 });
  expect((await request.get(url, { headers })).status()).toBe(404);
});

for (const path of ['', '/original-files', '/original-files/summary']) {
  test(`requires authentication: /user/me/export${path}`, async ({
    request,
  }) => {
    const response = await request.get(`${API_URL}/user/me/export${path}`, {
      headers: apiHeaders(),
    });
    expect(response.status()).toBe(401);
  });
}
