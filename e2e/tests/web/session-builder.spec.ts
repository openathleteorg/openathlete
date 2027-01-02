import { type Page, expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

async function planTraining(page: Page) {
  await page.goto('/dashboard/calendar');
  const day = page.locator('[data-calendar-day]').nth(9);
  await day.hover();
  await day.locator('[data-calendar-day-plan]').click();
  await page.getByRole('menuitem', { name: 'Plan a session' }).click();
  return page.getByRole('dialog');
}

test('session objectives appear on the calendar and can be cleared on edit', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  const form = await planTraining(page);
  await form.locator('[data-session-name]').fill('Hilly run');
  const picker = form.getByRole('button', { name: 'Session objectives' });
  await picker.click();
  const group = form.getByRole('group', { name: 'Session objectives' });
  await group.getByRole('button', { name: 'Endurance' }).click();
  await group.getByRole('button', { name: 'Climbing' }).click();
  await form.locator('[data-event-submit]').click();
  await expect(form).toBeHidden();

  const card = page.locator('.calendar-event', { hasText: 'Hilly run' });
  await expect(card).toContainText('Endurance · Climbing');
  await card.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await picker.click();
  await expect(group.getByRole('button', { pressed: true })).toHaveCount(2);
  await group.getByRole('button', { name: 'Clear objectives' }).click();
  await form.locator('[data-event-submit]').click();
  await expect(form).toBeHidden();
  await page.reload();
  await expect(card).toBeVisible();
  await expect(
    card.getByRole('group', { name: 'Session objectives' }),
  ).toHaveCount(0);
});

interface StoredStep {
  stepType: string;
  durationType: string;
  durationValue: number | null;
  exerciseRef?: string | null;
  repeatBlock?: { repetitions: number; kind: string; childSteps: StoredStep[] };
}

test('a structured run is typed in a few seconds and saved as written', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  const form = await planTraining(page);

  const quick = form.locator('[data-quick-add]');
  for (const line of ["15' Z2", "6x(1km Z4 / 2' Z1)", "10' Z1"]) {
    await quick.fill(line);
    await quick.press('Enter');
  }

  // Warm-up and cool-down come from their place around the efforts
  const rows = form.locator('[data-step-row]');
  await expect(rows).toHaveCount(4);
  await expect(rows.first().locator('[data-step-type]')).toHaveText('Warm-up');
  await expect(rows.last().locator('[data-step-type]')).toHaveText('Cool-down');
  await expect(form.locator('[data-repeat-count]')).toHaveValue('6');
  // The session is named after its main set until the coach names it
  await expect(form.locator('[data-session-name]')).toHaveValue('6 × 1 km');

  // The repeat count edits in place; undo takes it back
  await form.getByRole('button', { name: 'One more' }).click();
  await expect(form.locator('[data-repeat-count]')).toHaveValue('7');
  await form.getByRole('button', { name: 'Undo' }).click();
  await expect(form.locator('[data-repeat-count]')).toHaveValue('6');

  // The same session, as text
  await form.locator('[data-builder-mode="text"]').click();
  await expect(form.getByLabel('Session as text')).toHaveValue(
    '- 15m Z2\n\n6x\n- 1km Z4\n- 2m Z1\n\n- 10m Z1',
  );

  // The calendar shows the session before the API answers: wait for the save
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/event'),
  );
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  expect((await saved).ok()).toBe(true);
  await expect(
    page.locator('.calendar-event', { hasText: '6 × 1 km' }),
  ).toBeVisible();

  const events = (await (
    await request.get(`${API_URL}/event`, {
      headers: apiHeaders(undefined, athlete.accessToken),
    })
  ).json()) as { eventId: number }[];
  const stored = (await (
    await request.get(`${API_URL}/event/${events[0].eventId}`, {
      headers: apiHeaders(undefined, athlete.accessToken),
    })
  ).json()) as { workout: { steps: StoredStep[] } };
  const steps = [...stored.workout.steps].sort(
    (a, b) =>
      (a as never as { orderIndex: number }).orderIndex -
      (b as never as { orderIndex: number }).orderIndex,
  );
  expect(steps.map((step) => step.stepType)).toEqual([
    'WARMUP',
    'REPEAT',
    'COOLDOWN',
  ]);
  expect(steps[1].repeatBlock).toMatchObject({ repetitions: 6 });
  expect(problems).toEqual([]);
});

test('the target editor stays inside a short viewport and scrolls to its actions', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  const form = await planTraining(page);
  await form.locator('[data-add-step="WARMUP"]').click();
  const trigger = form.locator('[data-panel-add-target]');
  await trigger.evaluate((element) => element.scrollIntoView({ block: 'end' }));
  await trigger.click();
  const editor = page.locator('[data-slot="popover-content"]');
  await editor.getByRole('checkbox').check();
  await expect
    .poll(async () => {
      const box = await editor.boundingBox();
      const viewport = page.viewportSize()!;
      return (
        !!box &&
        box.y >= 0 &&
        box.x >= 0 &&
        box.y + box.height <= viewport.height + 1 &&
        box.x + box.width <= viewport.width + 1
      );
    })
    .toBe(true);
  await editor.hover();
  await page.mouse.wheel(0, 500);
  const cancel = editor.getByRole('button', { name: 'Cancel' });
  await expect(cancel).toBeInViewport();
  await cancel.click();
  await expect(editor).toBeHidden();
});

test('a session is built with clicks alone, the way the old builder did', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  const form = await planTraining(page);

  // One tap adds a step and opens its panel: fields and presets, no syntax
  await form.locator('[data-add-step="WARMUP"]').click();
  const panel = form.locator('[data-step-panel]');
  await expect(panel).toHaveCount(1);
  await panel.locator('[data-panel-minutes]').fill('15');
  await panel.locator('[data-panel-done]').click();
  await expect(panel).toHaveCount(0);

  // A repeat comes with an effort and its recovery
  await form.locator('[data-add-step="REPEAT"]').click();
  await expect(form.locator('[data-repeat-count]')).toHaveValue('4');
  await form.getByRole('button', { name: 'One more' }).click();

  // The effort becomes 1 km, with a cue for the athlete
  const effort = form.locator('[data-step-row]').nth(1);
  await effort.locator('[data-step-edit]').click();
  await panel.locator('[data-panel-length-kind="distance"]').click();
  await panel.getByRole('button', { name: '1 km', exact: true }).click();
  await panel.locator('[data-panel-notes]').fill('Relaxed shoulders');
  await panel.locator('[data-panel-done]').click();
  await expect(effort.locator('[data-step-length]')).toHaveText('1 km');

  await form.locator('[data-add-step="COOLDOWN"]').click();
  await form.locator('[data-panel-done]').click();
  await expect(form.locator('[data-step-row]')).toHaveCount(4);
  await expect(form.locator('[data-session-name]')).toHaveValue('5 × 1 km');

  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/event'),
  );
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  expect((await saved).ok()).toBe(true);

  const events = (await (
    await request.get(`${API_URL}/event`, {
      headers: apiHeaders(undefined, athlete.accessToken),
    })
  ).json()) as { eventId: number }[];
  const stored = (await (
    await request.get(`${API_URL}/event/${events[0].eventId}`, {
      headers: apiHeaders(undefined, athlete.accessToken),
    })
  ).json()) as { workout: { steps: (StoredStep & { orderIndex: number })[] } };
  const steps = [...stored.workout.steps].sort(
    (a, b) => a.orderIndex - b.orderIndex,
  );
  expect(
    steps.map((step) => [step.stepType, step.durationType, step.durationValue]),
  ).toEqual([
    ['WARMUP', 'TIME', 900],
    ['REPEAT', expect.anything(), null],
    ['COOLDOWN', 'TIME', 600],
  ]);
  expect(steps[1].repeatBlock?.repetitions).toBe(5);
  const [stored1km] = [...(steps[1].repeatBlock?.childSteps ?? [])].sort(
    (a, b) =>
      (a as never as { orderIndex: number }).orderIndex -
      (b as never as { orderIndex: number }).orderIndex,
  );
  expect(stored1km).toMatchObject({
    stepType: 'INTERVAL_ACTIVE',
    durationType: 'DISTANCE',
    durationValue: 1000,
    notes: 'Relaxed shoulders',
  });
  expect(problems).toEqual([]);
});

test('a block saved from a session is added to the next one', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  let form = await planTraining(page);
  const quick = form.locator('[data-quick-add]');
  await quick.fill("6x(1km Z4 / 2' Z1)");
  await quick.press('Enter');

  await form
    .locator('[data-repeat-row]')
    .getByRole('button', { name: 'More actions' })
    .click();
  await page.getByRole('menuitem', { name: 'Save as a block' }).click();
  await page.locator('[data-block-name]').fill('My track set');
  await page.locator('[data-block-name]').press('Enter');
  await expect(page.locator('[data-block-name]')).toHaveCount(0);
  // Naming the block neither sent nor closed the session under it
  await expect(form.locator('[data-repeat-count]')).toHaveValue('6');

  await page.reload();
  form = await planTraining(page);
  const block = page.locator('[data-saved-block="My track set"]');
  await form.locator('[data-presets]').click();
  await block.getByRole('menuitem', { name: /^My track set/ }).click();
  await expect(form.locator('[data-repeat-count]')).toHaveValue('6');
  await expect(form.locator('[data-step-row]')).toHaveCount(2);
  await expect(form.locator('[data-step-length]').first()).toHaveText('1 km');

  await form.locator('[data-presets]').click();
  await block.getByRole('menuitem', { name: /^Rename/ }).click();
  await page.locator('[data-block-name]').fill('Track');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-block-name]')).toHaveCount(0);

  await form.locator('[data-presets]').click();
  const renamed = page.locator('[data-saved-block="Track"]');
  await renamed.getByRole('menuitem', { name: /^Delete/ }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Delete “Track”')).toHaveCount(0);
  await form.locator('[data-presets]').click();
  await expect(page.getByRole('menuitem', { name: /^Warm-up/ })).toBeVisible();
  await expect(renamed).toHaveCount(0);
  // The session keeps the steps the block gave it
  await expect(page.locator('[data-repeat-count]')).toHaveValue('6');
  expect(problems).toEqual([]);
});

test('the builder opens in the mode the coach last chose', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  let form = await planTraining(page);
  await expect(form.locator('[data-builder-mode="blocks"]')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await form.locator('[data-builder-mode="text"]').click();
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);

  form = await planTraining(page);
  await expect(form.getByLabel('Session as text')).toBeVisible();
});

test('a session written as text comes back as blocks', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  const form = await planTraining(page);

  await form.locator('[data-builder-mode="text"]').click();
  const text = form.getByLabel('Session as text');
  await text.fill('- 10m Z1\n- 4x(3m Z4 / 90s Z1)\n- vite');
  // The line it cannot read is pointed at, the blocks wait for a clean text
  await expect(form.getByText('Line 3')).toBeVisible();
  await text.fill('- 10m Z1\n- 4x(3m Z4 / 90s Z1)\n- 5m Z1');
  await expect(
    form.getByText('One step per line', { exact: false }),
  ).toBeVisible();

  await form.locator('[data-builder-mode="blocks"]').click();
  await expect(form.locator('[data-step-row]')).toHaveCount(4);
  await expect(form.locator('[data-repeat-count]')).toHaveValue('4');
  await expect(form.locator('[data-builder-total]')).toHaveText('33 min');
  expect(problems).toEqual([]);
});

test('a strength session is built from the exercise library', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  const form = await planTraining(page);

  await form.getByRole('radio', { name: /Strength/ }).click();
  const quick = form.locator('[data-strength-quick]');
  await quick.fill("barbell squat 3x5 @80kg r2'");
  await expect(
    form.getByText('→ Barbell full squat', { exact: false }),
  ).toBeVisible();
  await quick.press('Enter');

  // A superset of two exercises picked in the library
  await form.locator('[data-add-group]').click();
  await page.getByRole('menuitem', { name: /Superset/ }).click();
  const picker = page.locator('[data-exercise-picker]');
  await picker.locator('[data-exercise-search]').fill('pull-up');
  await picker.locator('[data-exercise-option="c:pull-up"]').click();
  await picker.locator('[data-exercise-search]').fill('push-up');
  await picker.locator('[data-exercise-option="c:push-up"]').click();
  await picker.locator('[data-exercise-picker-done]').click();

  await expect(
    form.locator('[data-strength-block="exercise"] [data-set-row]'),
  ).toHaveCount(3);
  await expect(form.locator('[data-group-member]')).toHaveCount(2);
  await expect(form.locator('[data-session-name]')).toHaveValue(
    'Barbell full squat, Pull-up, Push-up',
  );
  // The calendar shows the session before the API answers: wait for the save
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/event'),
  );
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  expect((await saved).ok()).toBe(true);
  await expect(
    page.locator('.calendar-event', { hasText: 'Barbell full squat' }),
  ).toBeVisible();

  const headers = apiHeaders(undefined, athlete.accessToken);
  const [event] = (await (
    await request.get(`${API_URL}/event`, { headers })
  ).json()) as {
    eventId: number;
  }[];
  const stored = (await (
    await request.get(`${API_URL}/event/${event.eventId}`, { headers })
  ).json()) as { sport: string; workout: { steps: StoredStep[] } };
  expect(stored.sport).toBe('STRENGTH');
  const repeats = stored.workout.steps.map((step) => step.repeatBlock);
  expect(repeats).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        repetitions: 3,
        kind: 'REPEAT',
        childSteps: expect.arrayContaining([
          expect.objectContaining({
            exerciseRef: 'c:barbell-full-squat',
            durationType: 'REPS',
            durationValue: 5,
          }),
        ]),
      }),
      expect.objectContaining({ kind: 'SUPERSET', repetitions: 3 }),
    ]),
  );
  expect(problems).toEqual([]);
});

test('a step is dragged after a repeat, or into it when pushed right', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  const form = await planTraining(page);

  const quick = form.locator('[data-quick-add]');
  for (const line of ["10' Z1", "6x(1km Z4 / 2' Z1)"]) {
    await quick.fill(line);
    await quick.press('Enter');
  }
  const levels = () =>
    form
      .locator('[data-step-row]')
      .evaluateAll((rows) =>
        rows.map(
          (row) =>
            `${row.closest('[role="listitem"]')?.className.includes('border-x') ? 'in' : 'top'} ${row.querySelector('[data-step-length]')?.textContent}`,
        ),
      );
  const drag = async (row: number, toY: number, dx: number) => {
    const handle = form
      .locator('[data-step-row]')
      .nth(row)
      .getByRole('button', { name: 'Drag to move' });
    const box = (await handle.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i += 1) {
      await page.mouse.move(x + (dx * i) / 12, y + ((toY - y) * i) / 12);
    }
    await page.mouse.up();
  };

  // Below the repeat that ends the session: after it, not in it
  const addInside = (await form
    .getByRole('button', { name: 'Add a step' })
    .boundingBox())!;
  await drag(0, addInside.y + addInside.height + 12, 0);
  await expect.poll(levels).toEqual(['in 1 km', "in 2'", "top 10'"]);
  // It now ends the session: the cool-down
  await expect(
    form.locator('[data-step-row]').last().locator('[data-step-type]'),
  ).toHaveText('Cool-down');

  // Pushed right, it goes in the repeat above
  const last = (await form.locator('[data-step-row]').last().boundingBox())!;
  await drag(2, last.y - 20, 40);
  await expect.poll(levels).toEqual(['in 1 km', "in 2'", "in 10'"]);
  expect(problems).toEqual([]);
});

test('a runner with pace zones builds in paces', async ({ page, request }) => {
  const athlete = await createAthlete(request);
  const headers = apiHeaders(undefined, athlete.accessToken);
  const me = (await (
    await request.get(`${API_URL}/athlete/me`, { headers })
  ).json()) as { athleteId: number };
  // Sign-up gives heart rate zones; pace zones come on top
  for (let index = 0; index < 5; index++) {
    const response = await request.post(`${API_URL}/training-zone`, {
      headers,
      data: {
        name: `Pace ${index + 1}`,
        type: 'PACE',
        // Decimal minutes per km, slowest zone first; min is the faster bound
        min: 6 - index * 0.5,
        max: 6.5 - index * 0.5,
        color: '#3b82f6',
        sports: [],
        athleteId: me.athleteId,
      },
    });
    expect(response.status(), await response.text()).toBe(201);
  }
  await signIn(page, athlete);
  const problems = trackPageProblems(page);
  let form = await planTraining(page);

  // The zone row switches from heart rate to pace
  const pace = form.locator('[data-zone-palette] [data-zone-type="PACE"]');
  await expect(
    form.locator('[data-zone-palette] [data-zone-type="HEARTRATE"]'),
  ).toHaveAttribute('aria-checked', 'true');
  await pace.click();
  await expect(pace).toHaveAttribute('aria-checked', 'true');
  await form.locator('[data-zone-palette] button', { hasText: /^Z4$/ }).click();

  // A pace typed in the step's own pace field, in the user's units
  await form.locator('[data-step-edit]').first().click();
  const panel = form.locator('[data-step-panel]');
  await panel.locator('[data-panel-add-pace]').click();
  const paceInput = page.locator('[data-pace-input]');
  await expect(paceInput).toHaveAttribute('placeholder', '4:20-4:30/km');
  await paceInput.fill('4:20-4:30/km');
  await paceInput.press('Enter');
  await panel.locator('[data-panel-done]').click();

  await form.locator('[data-builder-mode="text"]').click();
  const text = form.getByLabel('Session as text');
  await expect(text).toHaveValue(/^- 5m 4:20-4:30\/km$/);
  await form.locator('[data-builder-mode="blocks"]').click();

  // The next session opens on pace zones again
  form = await planTraining(page);
  await expect(
    form.locator('[data-zone-palette] [data-zone-type="PACE"]'),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(form.locator('[data-quick-add]')).toHaveAttribute(
    'placeholder',
    "E.g. 6x(1km 3:50/km / 2' Z1)",
  );
  expect(problems).toEqual([]);
});
