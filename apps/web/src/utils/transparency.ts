import { getLocale } from '@/paraglide/runtime';

/** The transparency page of the hosted website, in the app's language */
export function transparencyPageUrl(locale: string = getLocale()): string {
  // The website serves English at its root
  // The website has no Japanese or Chinese pages yet.
  const prefix =
    locale === 'en' ||
    locale === 'ja' ||
    locale === 'zh-Hant' ||
    locale === 'zh-Hans'
      ? ''
      : `/${locale.toLowerCase()}`;
  return `https://openathlete.org${prefix}/transparency`;
}
