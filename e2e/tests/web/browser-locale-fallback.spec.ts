import { expect, test } from '@playwright/test';

import { WEB_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

// The guest guard probes the profile before login; only that 401 is expected.
const anonymousProblems = (problems: string[]) =>
  problems.filter(
    (message) => message !== `HTTP 401 GET ${WEB_URL}/api/user/me`,
  );

test.use({ locale: 'ja-JP', storageState: { cookies: [], origins: [] } });

test('uses the configured instance fallback when the browser is unsupported', async ({
  page,
}) => {
  const fallback = process.env.E2E_APP_DEFAULT_LOCALE || 'en';
  const problems = trackPageProblems(page);
  await page.goto('/auth/login');
  await expect(page.locator('html')).toHaveAttribute('lang', fallback);
  await expect(
    page.locator('meta[name="openathlete-default-locale"]'),
  ).toHaveAttribute('content', fallback);
  expect(anonymousProblems(problems)).toEqual([]);
});

test('a saved choice still wins over the configured fallback', async ({
  page,
  context,
}) => {
  await context.addCookies([{ name: 'OA_LOCALE', value: 'es', url: WEB_URL }]);
  const problems = trackPageProblems(page);
  await page.goto('/auth/login');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(
    page.getByRole('button', { name: 'Iniciar sesión', exact: true }),
  ).toBeVisible();
  expect(anonymousProblems(problems)).toEqual([]);
});

test('browser preferences still win over the configured fallback', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', {
      get: () => ['es-CO', 'en-US'],
    });
  });
  const problems = trackPageProblems(page);
  await page.goto('/auth/login');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(
    page.getByRole('button', { name: 'Iniciar sesión', exact: true }),
  ).toBeVisible();
  expect(anonymousProblems(problems)).toEqual([]);
});
