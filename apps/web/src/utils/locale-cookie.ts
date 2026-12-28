/** The cookie holding the app's language (see vite.config.ts). */
export const APP_LOCALE_COOKIE = 'OA_LOCALE';

const LEGACY_COOKIE = 'PARAGLIDE_LOCALE';
const LOCALES = [
  'en',
  'fr',
  'it',
  'es',
  'pt-BR',
  'de',
  'pl',
  'nl',
  'ja',
  'zh-Hant',
  'zh-Hans',
];
const MAX_AGE = 34560000; // 400 days, as Paraglide sets it

/**
 * Keeps the language people chose before the cookie was renamed. Several
 * PARAGLIDE_LOCALE cookies can coexist, one set for the whole parent
 * domain by another site: the app's own came later, so it is the last.
 */
export function adoptLegacyLocaleCookie(doc: Pick<Document, 'cookie'>) {
  const cookies = doc.cookie.split(';').map((cookie) => cookie.trim());
  if (cookies.some((cookie) => cookie.startsWith(`${APP_LOCALE_COOKIE}=`))) {
    return;
  }
  const legacy = cookies
    .filter((cookie) => cookie.startsWith(`${LEGACY_COOKIE}=`))
    .map((cookie) => cookie.slice(LEGACY_COOKIE.length + 1))
    .filter((locale) => LOCALES.includes(locale))
    .at(-1);
  if (legacy) {
    doc.cookie = `${APP_LOCALE_COOKIE}=${legacy}; path=/; max-age=${MAX_AGE}`;
  }
}

/** Paraglide's own key, where it keeps the language next to the cookie */
const LOCALE_STORAGE_KEY = 'PARAGLIDE_LOCALE';
/** Set while the language shown is only the app's default */
const DEFAULT_LOCALE_KEY = 'openathlete-locale-default';

let defaultAtStart = false;

/**
 * Notes, before Paraglide reads the language, whether this device already
 * had one: Paraglide writes it back on its first read, the default
 * included, so afterwards nothing tells a choice from the default.
 */
export function noteLocaleOrigin(
  doc: Pick<Document, 'cookie'>,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
) {
  const inCookie = doc.cookie
    .split(';')
    .some((cookie) => cookie.trim().startsWith(`${APP_LOCALE_COOKIE}=`));
  let stored: string | null = null;
  try {
    stored = storage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    // Storage can be blocked: the cookie alone says it then
  }
  if (inCookie || stored) return;
  defaultAtStart = true;
  try {
    storage.setItem(DEFAULT_LOCALE_KEY, '1');
  } catch {
    // Known for this page load only
  }
}

/** Whether the language shown is the default, nobody having chosen it here */
export function localeIsDefault(): boolean {
  if (defaultAtStart) return true;
  try {
    return localStorage.getItem(DEFAULT_LOCALE_KEY) === '1';
  } catch {
    return false;
  }
}

/** The language shown is now a choice, or the account's */
export function localeChosen() {
  defaultAtStart = false;
  try {
    localStorage.removeItem(DEFAULT_LOCALE_KEY);
  } catch {
    // Nothing kept, nothing to remove
  }
}
