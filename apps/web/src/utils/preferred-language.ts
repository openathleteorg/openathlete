import { type Locale, toLocale } from '@/paraglide/runtime';

const TRADITIONAL_CHINESE_REGIONS = new Set(['tw', 'hk', 'mo']);

function matchChineseLocale(subtags: readonly string[]): Locale {
  // BCP 47 script subtags take precedence over region subtags (e.g. zh-Hans-HK).
  if (subtags.includes('hant')) return 'zh-Hant';
  if (subtags.includes('hans')) return 'zh-Hans';
  if (subtags.some((subtag) => TRADITIONAL_CHINESE_REGIONS.has(subtag))) {
    return 'zh-Hant';
  }
  return 'zh-Hans';
}

/**
 * Resolves the first matching locale from browser language preferences.
 * Paraglide's built-in preferredLanguage strategy only tries the full tag and
 * the base language tag, so Chinese tags like zh-TW, zh-HK or zh-CN would not
 * match zh-Hant or zh-Hans and would fall through to later languages (e.g. en).
 */
export function resolvePreferredLanguage(
  nav: Pick<Navigator, 'languages' | 'language'>,
): Locale | undefined {
  const languages = nav.languages?.length
    ? nav.languages
    : nav.language
      ? [nav.language]
      : [];

  for (const tag of languages) {
    const normalized = tag.trim().replace(/_/g, '-');
    if (!normalized) continue;

    const exact = toLocale(normalized);
    if (exact) return exact;

    const [base, ...subtags] = normalized.toLowerCase().split('-');
    if (base === 'zh') return matchChineseLocale(subtags);

    const baseMatch = toLocale(base);
    if (baseMatch) return baseMatch;
  }

  return undefined;
}
