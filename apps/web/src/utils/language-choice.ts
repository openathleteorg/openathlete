import { UserAPI } from '@/api/user/user.api';
import { getLocale, isLocale, setLocale } from '@/paraglide/runtime';
import { localeChosen, localeIsDefault } from '@/utils/locale-cookie';
import type { SupportedLocale } from '@/utils/locales';

import type { EmailLanguage } from '@openathlete/shared';

/**
 * A language picked while signed out, saved to the profile at the next
 * sign-in. Paraglide's locale cookie cannot tell us: the first render writes
 * it for every visitor, with the default locale when nobody chose one.
 */
const STORAGE_KEY = 'openathlete-pending-language';

const EMAIL_LANGUAGE_BY_LOCALE: Record<SupportedLocale, EmailLanguage> = {
  en: 'EN',
  fr: 'FR',
  it: 'IT',
  es: 'ES',
  'pt-BR': 'PT_BR',
  de: 'DE',
  pl: 'PL',
  nl: 'NL',
  // No Japanese emails yet: Japanese users get the English ones.
  ja: 'EN',
  // No Chinese emails yet: Chinese users get the English ones.
  'zh-Hant': 'EN',
  'zh-Hans': 'EN',
};

/** Converts a Paraglide locale to the code stored by the API. */
export function toEmailLanguage(locale: SupportedLocale): EmailLanguage {
  return EMAIL_LANGUAGE_BY_LOCALE[locale] ?? 'EN';
}

/** Converts the code stored by the API to a Paraglide locale. */
export function fromEmailLanguage(language: EmailLanguage): SupportedLocale {
  const found = (
    Object.entries(EMAIL_LANGUAGE_BY_LOCALE) as [
      SupportedLocale,
      EmailLanguage,
    ][]
  ).find(([, code]) => code === language);
  return found ? found[0] : 'en';
}

/** The language the app is shown in, as the API saves it. */
export const currentLanguage = () =>
  toEmailLanguage(getLocale() as SupportedLocale);

export function rememberLanguageChoice(locale: SupportedLocale) {
  localeChosen();
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Storage can be blocked: the choice then stays on this device only
  }
}

function takePendingChoice() {
  try {
    const pending = localStorage.getItem(STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
    return pending;
  } catch {
    return null;
  }
}

/**
 * Keeps the language of the account (Stripe's pages, emails, notifications)
 * and the app's the same, at every start. A language chosen on this device
 * (a `?lang=` link, a pick before signing in, one picked here or on the
 * website earlier) goes to the account. Without one the app shows its
 * default only, so it takes the account's: once, with a reload, so that
 * every text is drawn again.
 */
export async function alignLanguage(
  saved: EmailLanguage,
  search = window.location.search,
) {
  const pending = takePendingChoice();
  const picked = [new URLSearchParams(search).get('lang'), pending].find(
    isLocale,
  ) as SupportedLocale | undefined;

  if (!picked && localeIsDefault()) {
    localeChosen();
    const locale = fromEmailLanguage(saved);
    if (locale === getLocale()) return;
    setLocale(locale, { reload: false });
    // Only when the language was kept: blocked cookies would reload forever
    if (getLocale() === locale) window.location.reload();
    return;
  }

  localeChosen();
  const language = toEmailLanguage(picked ?? (getLocale() as SupportedLocale));
  if (language === saved) return;
  try {
    await UserAPI.updateLanguage(language);
  } catch (error) {
    console.error('Failed to update language:', error);
  }
}
