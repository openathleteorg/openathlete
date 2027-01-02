import {
  type APIRequestContext,
  type Locator,
  type Page,
  expect,
  test,
} from '@playwright/test';

import { importRecentRun } from '../../support/activities';
import {
  type TestUser,
  apiHeaders,
  createAthlete,
  createCoachWithAthlete,
} from '../../support/api';
import { pageAs, signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

const sectionsOf = (editor: Locator) =>
  editor
    .locator('[data-layout-section]')
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('data-layout-section')),
    );

/** Retried: the comments and the charts load after the page */
const expectAbove = (upper: Locator, lower: Locator) =>
  expect
    .poll(async () => {
      const [a, b] = [await upper.boundingBox(), await lower.boundingBox()];
      return !!a && !!b && a.y < b.y;
    })
    .toBe(true);

async function storedLayout(request: APIRequestContext, user: TestUser) {
  const response = await request.get(`${API_URL}/user/me`, {
    headers: apiHeaders(undefined, user.accessToken),
  });
  return ((await response.json()) as { activityLayout: string[] | null })
    .activityLayout;
}

/**
 * Pressed until it is said: dnd-kit drops a key that comes while it measures
 * the list, and a section whose content just loaded can take two steps at once
 */
const moveUntil = (page: Page, said: Locator, key: string, text: string) =>
  expect(async () => {
    await page.keyboard.press(key);
    await expect(said).toContainText(text, { timeout: 300 });
  }).toPass({ intervals: [50] });

/** Moves the comments from the bottom to the top, with the keyboard alone */
async function commentsFirst(page: Page, editor: Locator) {
  const said = editor.locator('[aria-live="assertive"]');
  const total = (await sectionsOf(editor)).length;
  await editor.getByRole('button', { name: 'Move Comments' }).focus();
  await page.keyboard.press('Space');
  await expect(said).toHaveText(
    `Comments picked up, position ${total} of ${total}`,
  );
  await moveUntil(page, said, 'ArrowUp', `Comments, position 1 of ${total}`);
  await page.keyboard.press('Space');
  await expect(said).toHaveText(`Comments put down at position 1 of ${total}`);
}

test('arranges the sections of an activity with the keyboard', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const { eventId } = await importRecentRun(request, athlete, 'RUNNING', 1, 30);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);

  await page.goto(`/dashboard/activity/${eventId}`);
  const activity = page.locator('[data-activity-page]');
  const comments = activity.locator('[data-event-comments]');
  const distance = activity.locator('[data-activity-stat="distance"]');
  await expect(distance).toBeVisible();
  // The default order leaves the comments at the bottom
  await expectAbove(distance, comments);

  const arrange = activity.getByRole('button', { name: 'Arrange' });
  await arrange.focus();
  await page.keyboard.press('Enter');
  const editor = activity.locator('[data-activity-layout-editor]');
  await expect(editor).toBeFocused();
  const initial = await sectionsOf(editor);
  await commentsFirst(page, editor);
  await expect
    .poll(() => sectionsOf(editor))
    .toEqual([
      'comments',
      ...initial.filter((section) => section !== 'comments'),
    ]);
  await expect
    .poll(async () => (await storedLayout(request, athlete))?.[0])
    .toBe('comments');

  await editor
    .getByRole('button', { name: 'Done', exact: true })
    .press('Enter');
  await expect(arrange).toBeFocused();
  await expectAbove(comments, distance);

  // Saved with the account, for the next visit
  await page.reload();
  await expect(distance).toBeVisible();
  await expectAbove(comments, distance);

  await arrange.click();
  await editor.getByRole('button', { name: 'Default order' }).click();
  await expect(
    editor.getByRole('status').filter({ hasText: 'Default order restored' }),
  ).toHaveCount(1);
  await expect.poll(() => sectionsOf(editor)).toEqual(initial);
  await editor.getByRole('button', { name: 'Done', exact: true }).click();
  await expectAbove(distance, comments);

  expect(problems).toEqual([]);
});

test('drags a section in the calendar dialog, and Escape keeps it open', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await importRecentRun(request, athlete, 'RUNNING', 1, 30);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);

  await page.goto('/dashboard/calendar');
  await page.getByText('RUNNING session').first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Arrange' }).click();
  const editor = dialog.locator('[data-activity-layout-editor]');
  const initial = await sectionsOf(editor);

  const plan = editor.getByRole('button', { name: 'Move Planned session' });
  await plan.focus();
  await page.keyboard.press('Space');
  const said = editor.locator('[aria-live="assertive"]');
  await moveUntil(page, said, 'ArrowDown', 'position 2');
  await page.keyboard.press('Escape');
  await expect(said).toContainText('Move cancelled');
  await expect(editor).toBeVisible();
  expect(await sectionsOf(editor)).toEqual(initial);

  // With the mouse: the first section below the second
  const from = (await plan.boundingBox())!;
  const second = editor.locator('[data-layout-section]').nth(1);
  const to = (await second.boundingBox())!;
  await page.mouse.move(from.x + 60, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, to.y + to.height, { steps: 10 });
  await page.mouse.up();
  await expect
    .poll(async () => (await sectionsOf(editor)).slice(0, 2))
    .toEqual([initial[1], initial[0]]);
  await expect
    .poll(async () => (await storedLayout(request, athlete))?.[1])
    .toBe(initial[0]);

  expect(problems).toEqual([]);
});

test('reads an order saved by another version of the app', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  const { eventId } = await importRecentRun(request, athlete, 'RUNNING', 1, 30);
  // One section this version does not know, and none of the others it has
  const saved = await request.patch(`${API_URL}/user`, {
    headers: apiHeaders(undefined, athlete.accessToken),
    data: { activityLayout: ['comments', 'fromTheFuture', 'charts', 'map'] },
  });
  expect(saved.ok()).toBe(true);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);

  await page.goto(`/dashboard/activity/${eventId}`);
  await page.getByRole('button', { name: 'Arrange' }).click();
  const sections = await sectionsOf(
    page.locator('[data-activity-layout-editor]'),
  );
  expect(sections).not.toContain('fromTheFuture');
  expect(new Set(sections).size).toBe(sections.length);
  // The laps are missing from the order: below the charts, as by default
  expect(sections[sections.indexOf('charts') + 1]).toBe('laps');
  expect(sections.indexOf('comments')).toBeLessThan(sections.indexOf('charts'));
  expect(problems).toEqual([]);
});

test('a coach has their own order', async ({ browser, request }) => {
  const { coach, athlete } = await createCoachWithAthlete(request);
  const { eventId } = await importRecentRun(request, athlete, 'RUNNING', 1, 30);
  const page = await pageAs(browser, coach);
  await page.goto(`/dashboard/activity/${eventId}`);
  await page.getByRole('button', { name: 'Arrange' }).click();
  await commentsFirst(page, page.locator('[data-activity-layout-editor]'));
  await expect
    .poll(async () => (await storedLayout(request, coach))?.[0])
    .toBe('comments');
  expect(await storedLayout(request, athlete)).toBeNull();
  await page.context().close();
});
