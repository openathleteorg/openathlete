import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete, linkCoach } from '../../support/api';
import { signIn } from '../../support/browser';
import { BILLING_API_URL } from '../../support/env';

// On the free plan, only the column of the demo athlete opens
test('a free coach plans side by side with the demo athlete only', async ({
  page,
  request,
}) => {
  test.slow();
  const coach = await createAthlete(request, {
    roles: ['COACH'],
    firstName: 'Coach',
  });
  const headers = apiHeaders(undefined, coach.accessToken);
  const added = await request.post(`${BILLING_API_URL}/coach/demo-athlete`, {
    headers,
  });
  expect(added.status(), await added.text()).toBe(201);
  const { athleteId: demoId } = (await added.json()) as { athleteId: number };
  for (const firstName of ['Ana', 'Ben'])
    await linkCoach(
      request,
      coach,
      await createAthlete(request, { firstName }),
    );
  const coached = (await (
    await request.get(`${BILLING_API_URL}/athlete/coached`, { headers })
  ).json()) as { athleteId: number }[];
  const [ana, ben] = coached
    .map(({ athleteId }) => athleteId)
    .filter((athleteId) => athleteId !== demoId);

  await signIn(page, coach);
  // Without a pair in the address, the demo athlete comes first
  await page.goto('/dashboard/coach/side-by-side');
  await expect(
    page.locator(`[data-board-cell^="${demoId}/"]`).first(),
  ).toBeVisible();
  // Beside it, a real athlete's plan stays closed
  await expect(
    page.locator('[data-locked-feature="coach-side-by-side"]'),
  ).toBeVisible();
  for (const athleteId of [ana, ben])
    await expect(
      page.locator(`[data-board-cell^="${athleteId}/"]`),
    ).toHaveCount(0);

  await page.goto(`/dashboard/coach/side-by-side?left=${ana}&right=${ben}`);
  await expect(
    page.locator('[data-locked-feature="coach-side-by-side"]'),
  ).toBeVisible();
  await expect(page.locator('[data-board-cell]')).toHaveCount(0);
  // Still a way out: another athlete can be picked
  await expect(page.locator('[data-board-athlete="left"]')).toBeEnabled();
});
