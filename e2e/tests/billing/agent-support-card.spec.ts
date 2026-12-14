import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { BILLING_API_URL } from '../../support/env';

// Connecting agents is free: the settings say who pays for it, once an agent
// is connected, and never on the consent page. The instance without billing
// shows no card (tests/web/ai-agents.spec.ts).

test('the agents settings say who funds the free access, and lead to the offer', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await signIn(page, athlete);
  await page.goto('/dashboard/settings?tab=agents');
  const card = page.locator('[data-agent-support-card]');
  await expect(page.getByText('No agent is connected yet.')).toBeVisible();
  await expect(card).toHaveCount(0);

  const token = await request.post(`${BILLING_API_URL}/mcp/tokens`, {
    headers: apiHeaders(undefined, athlete.accessToken),
    data: { name: 'Training script', scopes: ['read'], expiresInDays: null },
  });
  expect(token.status(), await token.text()).toBe(201);
  await page.reload();
  await expect(card).toContainText('Connecting AI agents is free for everyone');

  await card.getByRole('button', { name: 'Become a Supporter' }).click();
  await expect(page.locator('[data-supporter-offer]')).toBeVisible();
  await page.keyboard.press('Escape');

  await card.getByRole('button', { name: 'Close' }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(
    page.locator('[data-mcp-connection="Training script"]'),
  ).toBeVisible();
  await expect(card).toHaveCount(0);
});
