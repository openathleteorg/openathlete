import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { WEB_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test('shows webhook credentials once and lets the athlete replace or revoke them', async ({
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/settings?tab=connectors');
  const section = page.locator('[data-connector-provider="rungap"]');
  const options = section.getByRole('button', {
    name: 'Webhook – RunGap',
    exact: true,
  });
  await expect(options).toHaveAttribute('aria-expanded', 'false');
  await options.click();
  const generate = section.getByRole('button', {
    name: 'Generate upload token',
  });
  const replace = section.getByRole('button', { name: 'Replace upload token' });
  const revoke = section.getByRole('button', { name: 'Revoke upload token' });
  const url = section.getByText('Webhook URL', { exact: true });
  const passkey = section.getByText('Passkey', { exact: true });
  // A previous failed run may have left the shared athlete's token active.
  await expect(generate.or(revoke)).toBeVisible();
  const dialog = page.getByRole('dialog');
  const confirm = (name: string) =>
    dialog.getByRole('button', { name, exact: true }).click();
  if (await revoke.isVisible()) {
    await revoke.click();
    await confirm('Revoke upload token');
  }

  await expect(section.getByText('Inactive', { exact: true })).toBeVisible();
  await generate.click();
  await expect(section.getByText('Active', { exact: true })).toBeVisible();
  await expect(url).toBeVisible();
  await expect(passkey).toBeVisible();
  await expect(
    section.getByRole('button', { name: 'Copy', exact: true }),
  ).toHaveCount(2);
  await options.click();
  await options.click();
  await expect(passkey).toHaveCount(0);
  await expect(replace).toBeVisible();

  await page.reload();
  await expect(section.getByText('Active', { exact: true })).toBeVisible();
  await expect(options).toHaveAttribute('aria-expanded', 'false');
  await options.click();
  await expect(url).toHaveCount(0);
  const generic = page.locator('[data-connector-provider="generic"]');
  await expect(generic.getByText('Inactive', { exact: true })).toBeVisible();
  await generic
    .getByRole('button', { name: 'Webhook – Generic', exact: true })
    .click();
  await generic.getByRole('button', { name: 'Generate upload token' }).click();
  await expect(
    generic.getByText(`${WEB_URL}/api/activity-import/webhook/upload`, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    generic.getByText('Upload token', { exact: true }),
  ).toBeVisible();
  await expect(generic.getByText('Passkey', { exact: true })).toHaveCount(0);
  await expect(generic.getByText('Last upload received:')).toHaveCount(0);
  const token = await generic.getByText(/^oa_upload_[\w-]{43}$/).innerText();
  const copy = generic.getByRole('button', { name: 'Copy', exact: true });
  await copy.first().click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `${WEB_URL}/api/activity-import/webhook/upload`,
  );
  await copy.last().click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(token);
  const delivery = await page.request.post(
    `${WEB_URL}/api/activity-import/webhook/upload`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
      },
      data: readFileSync(
        path.join(import.meta.dirname, '../../fixtures/synthetic-run.fit'),
      ),
    },
  );
  expect(delivery.status(), await delivery.text()).toBe(200);
  await replace.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toContainText('Webhook – RunGap');
  await page.keyboard.press('Escape');
  await expect(replace).toBeFocused();
  await expect(passkey).toHaveCount(0);
  await replace.click();
  await confirm('Replace upload token');
  await expect(passkey).toBeVisible();
  await revoke.click();
  await confirm('Cancel');
  await expect(revoke).toBeFocused();
  await expect(passkey).toBeVisible();
  await revoke.click();
  await confirm('Revoke upload token');
  await expect(generate).toBeVisible();
  await expect(url).toHaveCount(0);
  await expect(section.getByText('Inactive', { exact: true })).toBeVisible();

  await page.locator('a[href$="tab=profile"]:visible').first().click();
  await expect(generic).toHaveCount(0);
  await page.locator('a[href$="tab=connectors"]:visible').first().click();
  await expect(generic.getByText('Active', { exact: true })).toBeVisible();
  await expect(generic.getByText(/^Last upload received: /)).toBeVisible();
  await expect(section.getByText('Last upload received:')).toHaveCount(0);
  await generic
    .getByRole('button', { name: 'Webhook – Generic', exact: true })
    .click();
  await generic.getByRole('button', { name: 'Revoke upload token' }).click();
  await expect(dialog).toContainText('Webhook – Generic');
  await confirm('Revoke upload token');
  await expect(
    generic.getByRole('button', { name: 'Generate upload token' }),
  ).toBeVisible();
  await expect(generic.getByText('Inactive', { exact: true })).toBeVisible();
  await expect(generic.getByText('Last upload received:')).toHaveCount(0);
  expect(problems).toEqual([]);
});
