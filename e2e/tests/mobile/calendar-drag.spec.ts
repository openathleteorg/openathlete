import { type Page, expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';

test.use({ storageState: { cookies: [], origins: [] } });

const DAY = 24 * 3600 * 1000;

/** One finger down, held, moved in steps, then lifted, as a phone sends it */
async function touchDrag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  hold: number,
) {
  const client = await page.context().newCDPSession(page);
  const send = (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    touchPoints: { x: number; y: number }[],
  ) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('touchStart', [from]);
  await page.waitForTimeout(hold);
  const steps = 12;
  for (let step = 1; step <= steps; step++) {
    await send('touchMove', [
      {
        x: from.x + ((to.x - from.x) * step) / steps,
        y: from.y + ((to.y - from.y) * step) / steps,
      },
    ]);
  }
  await send('touchEnd', []);
}

test('a session held then dragged moves to another day of the agenda', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const planned = new Date();
  planned.setUTCHours(16, 0, 0, 0);
  const created = await request.post(`${API_URL}/event`, {
    headers: apiHeaders(undefined, athlete.accessToken),
    data: {
      type: 'TRAINING',
      name: 'Tempo run',
      sport: 'RUNNING',
      description: '',
      goalDuration: 30 * 60,
      startDate: planned.toISOString(),
      endDate: new Date(planned.getTime() + 3600_000).toISOString(),
    },
  });
  expect(created.status(), await created.text()).toBe(201);

  await signIn(page, athlete);
  await page.goto('/dashboard/calendar?view=month');
  const row = (date: Date) =>
    page.locator(
      `[data-mobile-calendar-day="${date.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })}"]`,
    );
  const card = page.locator('.calendar-event', { hasText: 'Tempo run' });
  const target = row(new Date(planned.getTime() + 2 * DAY));
  await expect(row(planned).locator(card)).toBeVisible();
  await expect(target).toBeVisible();
  await page.waitForLoadState('networkidle');

  const center = async (locator: typeof card) => {
    const box = (await locator.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };

  // Moving at once scrolls the list: the session stays where it is
  const start = await center(card);
  await touchDrag(page, start, { x: start.x, y: start.y + 60 }, 0);
  await expect(row(planned).locator(card)).toBeVisible();

  await page.waitForTimeout(500);
  await touchDrag(page, await center(card), await center(target), 400);
  await expect(target.locator(card)).toBeVisible();

  // Saved, not only shown
  await page.reload();
  await expect(target.locator(card)).toBeVisible();
});
