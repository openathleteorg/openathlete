import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { API_URL } from '../../support/env';

// OpenAthlete World's progress on the production images: the wallet's first
// opening, a purchase, a segment time on its leaderboard, a route's badge

const SPRINT = 'sprint:beach-road:f:0';

test('opens the wallet, sells, ranks and awards a badge', async ({
  request,
}) => {
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  const post = (path: string, data: unknown) =>
    request.post(`${API_URL}/world/${path}`, { headers, data });

  const fresh = await request.get(`${API_URL}/world/progress`, { headers });
  expect(fresh.status()).toBe(200);
  expect(await fresh.json()).toMatchObject({ started: false, sparks: 0 });

  // The first visit: the welcome Sparks, what the rider wears kept
  const started = await post('progress/start', {
    wearing: ['jersey:2f7fe0', 'frame:aero'],
  });
  expect(started.status(), await started.text()).toBe(201);
  const wallet = (await started.json()) as { sparks: number; owned: string[] };
  expect(wallet.sparks).toBeGreaterThanOrEqual(70);

  // A colour within reach, then a dream far out of it
  const bought = await post('shop/purchase', { itemId: 'helmet:6ec1fc' });
  expect(bought.status(), await bought.text()).toBe(201);
  const after = (await bought.json()) as { sparks: number; owned: string[] };
  expect(after.owned).toContain('helmet:6ec1fc');
  expect(after.sparks).toBe(wallet.sparks - 70);
  expect(
    (await post('shop/purchase', { itemId: 'bike:d4af37' })).status(),
  ).toBe(409);

  // A sprint: the first time is a record, on the board
  const effort = await post('efforts', {
    segmentId: SPRINT,
    timeMs: 31_000,
    distanceM: 300,
    gainM: 0,
    avgPowerW: 420,
  });
  expect(effort.status(), await effort.text()).toBe(201);
  expect(await effort.json()).toMatchObject({ record: true, rank: 1 });
  // A sprint at 100 km/h is not one
  expect(
    (
      await post('efforts', {
        segmentId: SPRINT,
        timeMs: 10_000,
        distanceM: 300,
        gainM: 0,
        avgPowerW: 420,
      })
    ).status(),
  ).toBe(422);
  const boards = await request.get(`${API_URL}/world/leaderboards`, {
    headers,
    params: { segmentIds: SPRINT },
  });
  expect(boards.status()).toBe(200);
  expect(await boards.json()).toEqual([
    expect.objectContaining({ segmentId: SPRINT, myBestMs: 31_000 }),
  ]);

  // The harbour loop ridden in full: its badge, once
  const ride = {
    routeId: 'harbour',
    lengthM: 5300,
    distanceM: 5310,
    movingS: 600,
  };
  const badge = await post('badges', ride);
  expect(badge.status(), await badge.text()).toBe(201);
  expect(await badge.json()).toMatchObject({ earned: true });
  expect(await (await post('badges', ride)).json()).toMatchObject({
    earned: false,
  });
});
