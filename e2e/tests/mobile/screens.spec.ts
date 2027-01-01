import { type Page, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { importRecentRun } from '../../support/activities';
import {
  apiHeaders,
  createAthlete,
  createCoachWithAthlete,
} from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

/**
 * What every screen of a phone owes its user, wherever it is: nothing past
 * the edge, no text too small to read, nothing too small to touch. A new
 * screen is added to the lists below, not given a test of its own.
 */
test.use({ storageState: { cookies: [], origins: [] } });
// Measures the screens, not their entrance
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const ATHLETE = [
  'today',
  'calendar',
  'statistics',
  'statistics?view=load',
  'statistics?view=capacities',
  'statistics?view=trends',
  'records',
  'metrics',
  'my-questionnaires',
  'messages',
  'profile',
  'settings?tab=profile',
  'settings?tab=connectors',
  'settings?tab=training_zones',
  'settings?tab=equipment',
  'settings?tab=clubs',
  'settings?tab=coaches',
  'settings?tab=ai',
  'migration',
];

/** The smallest text and target allowed; the labels of the tab bar are 11px */
const MIN_TEXT = 12;
const MIN_TARGET = 40;

async function faults(page: Page) {
  return page.evaluate(
    ([minText, minTarget]) => {
      const found: string[] = [];
      const { scrollWidth } = document.documentElement;
      if (scrollWidth > window.innerWidth)
        found.push(`${scrollWidth - window.innerWidth}px past the edge`);

      const visible = (element: Element) => {
        const { width, height } = element.getBoundingClientRect();
        const { visibility, opacity } = getComputedStyle(element);
        return (
          width > 1 &&
          height > 1 &&
          visibility !== 'hidden' &&
          opacity !== '0' &&
          // Drawings have their own scale
          !element.closest(
            '[aria-hidden=true], .sr-only, svg, .leaflet-container',
          )
        );
      };

      const text = document.createTreeWalker(document.body, 4);
      while (text.nextNode()) {
        const parent = text.currentNode.parentElement;
        const value = text.currentNode.textContent?.trim();
        if (!value || !parent || parent.closest('[data-app-tab-bar]')) continue;
        const size = parseFloat(getComputedStyle(parent).fontSize);
        if (size < minText - 0.1 && visible(parent))
          found.push(`${size}px text "${value.slice(0, 30)}"`);
      }

      for (const target of document.querySelectorAll(
        'main button, main a, header button, nav a',
      )) {
        // A link inside a sentence follows its line, a control inside a
        // label is touched through it
        if (
          !visible(target) ||
          target.closest('label') ||
          getComputedStyle(target).display === 'inline'
        )
          continue;
        // An ::after may extend what is touched beyond what is seen
        const after = getComputedStyle(target, '::after');
        const extra =
          after.content !== 'none' && after.position === 'absolute'
            ? Math.max(0, -2 * parseFloat(after.top) || 0)
            : 0;
        const height = target.getBoundingClientRect().height + extra;
        if (height < minTarget)
          found.push(
            `${Math.round(height)}px target "${(
              target.getAttribute('aria-label') ??
              target.textContent ??
              ''
            )
              .trim()
              .slice(0, 30)}"`,
          );
      }
      return found;
    },
    [MIN_TEXT, MIN_TARGET],
  );
}

async function checkScreens(page: Page, screens: string[]) {
  const problems = trackPageProblems(page);
  for (const screen of screens) {
    await page.goto(`/dashboard/${screen}`);
    await expect(page.locator('main').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect.soft(await faults(page), screen).toEqual([]);
  }
  expect(problems).toEqual([]);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the screens of an athlete fit a phone (${colorScheme})`, async ({
    page,
    request,
  }) => {
    test.slow();
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const athlete = await createAthlete(request);
    const { eventId } = await importRecentRun(
      request,
      athlete,
      'RUNNING',
      1,
      30,
    );
    // Listed in the connectors, which hide the section without any
    const device = await request.post(`${API_URL}/device-access`, {
      headers: apiHeaders(undefined, athlete.accessToken),
      data: { deviceId: randomUUID(), name: 'iPhone' },
    });
    expect(device.status(), await device.text()).toBe(201);
    await signIn(page, athlete);
    await checkScreens(page, [...ATHLETE, `activity/${eventId}`]);
  });
}

test('the screens of a coach fit a phone', async ({ page, request }) => {
  test.slow();
  const { coach, athleteId } = await createCoachWithAthlete(request);
  await signIn(page, coach);
  await checkScreens(page, [
    'coach',
    'calendar',
    `summary/${athleteId}`,
    `calendar/${athleteId}`,
    `statistics/${athleteId}`,
    `metrics/${athleteId}`,
    `notes/${athleteId}`,
    `monitoring/${athleteId}`,
    'questionnaires',
    'coach/measures',
    'routes',
    'messages',
    'settings?tab=athletes',
  ]);
});
