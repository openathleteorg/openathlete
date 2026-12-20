import { expect, test } from '@playwright/test';

import { apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL, WEB_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

// The guest guard probes the profile before login; only that 401 is expected.
const anonymousProblems = (problems: string[]) =>
  problems.filter(
    (message) => message !== `HTTP 401 GET ${WEB_URL}/api/user/me`,
  );

for (const [browserLocale, locale, login] of [
  ['es-CO', 'es', 'Iniciar sesión'],
  ['fr-CA', 'fr', 'Connexion'],
  ['pt-BR', 'pt-BR', 'Entrar'],
  ['de-AT', 'de', 'Anmelden'],
  ['pl-PL', 'pl', 'Logowanie'],
  ['nl-BE', 'nl', 'Inloggen'],
  ['ja-JP', 'ja', 'ログイン'],
  ['zh-TW', 'zh-Hant', '登入'],
  ['zh-CN', 'zh-Hans', '登录'],
  ['ko-KR', 'en', 'Login'],
]) {
  test.describe(`first visit with ${browserLocale}`, () => {
    test.use({
      locale: browserLocale,
      storageState: { cookies: [], origins: [] },
    });
    test('uses the first supported browser language or the English fallback', async ({
      page,
      context,
    }) => {
      expect(
        (await context.cookies()).some((cookie) => cookie.name === 'OA_LOCALE'),
      ).toBe(false);
      const problems = trackPageProblems(page);
      await page.goto('/auth/login');
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(
        page.getByRole('button', { name: login, exact: true }),
      ).toBeVisible();
      expect(anonymousProblems(problems)).toEqual([]);
    });
  });
}

test.describe('browser language priority', () => {
  test.use({ locale: 'es-CO', storageState: { cookies: [], origins: [] } });

  test('tries later preferred languages when the first is unsupported', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'languages', {
        get: () => ['sv-SE', 'de-AT', 'en-US'],
      });
    });
    const problems = trackPageProblems(page);
    await page.goto('/auth/login');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(
      page.getByRole('button', { name: 'Anmelden', exact: true }),
    ).toBeVisible();
    expect(anonymousProblems(problems)).toEqual([]);
  });

  test('respects an existing locale cookie instead of the browser', async ({
    page,
    context,
  }) => {
    await context.addCookies([
      { name: 'OA_LOCALE', value: 'fr', url: WEB_URL },
    ]);
    const problems = trackPageProblems(page);
    await page.goto('/auth/login');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(
      page.getByRole('button', { name: 'Connexion', exact: true }),
    ).toBeVisible();
    expect(anonymousProblems(problems)).toEqual([]);
  });

  test('respects a localStorage choice when cookies are absent', async ({
    page,
  }) => {
    await page.addInitScript(() =>
      localStorage.setItem('PARAGLIDE_LOCALE', 'it'),
    );
    const problems = trackPageProblems(page);
    await page.goto('/auth/login');
    await expect(page.locator('html')).toHaveAttribute('lang', 'it');
    await expect(
      page.getByRole('button', { name: 'Accedi', exact: true }),
    ).toBeVisible();
    expect(anonymousProblems(problems)).toEqual([]);
  });

  test('keeps the account language without treating detection as an explicit choice', async ({
    page,
    request,
  }) => {
    const athlete = await createAthlete(request);
    let languageWrites = 0;
    page.on('request', (req) => {
      if (
        req.method() === 'PATCH' &&
        new URL(req.url()).pathname.endsWith('/language')
      )
        languageWrites++;
    });
    await signIn(page, athlete);
    const problems = trackPageProblems(page);
    await page.goto('/dashboard/calendar');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(
      page.getByRole('link', { name: 'Calendar', exact: true }),
    ).toBeVisible();
    const me = await request.get(`${API_URL}/user/me`, {
      headers: apiHeaders(undefined, athlete.accessToken),
    });
    expect((await me.json()).language).toBe('EN');
    expect(languageWrites).toBe(0);
    expect(problems).toEqual([]);
  });
});
