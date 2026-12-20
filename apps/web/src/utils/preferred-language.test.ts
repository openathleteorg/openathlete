import { describe, expect, it } from 'vitest';

import { resolvePreferredLanguage } from './preferred-language';

const nav = (languages: string[], language = '') => ({ languages, language });

describe('resolvePreferredLanguage', () => {
  it.each([
    ['zh-TW', 'zh-Hant'],
    ['zh-HK', 'zh-Hant'],
    ['zh-MO', 'zh-Hant'],
    ['zh-Hant', 'zh-Hant'],
    ['zh-Hant-HK', 'zh-Hant'],
    ['zh-Hant-SG', 'zh-Hant'],
    ['zh_TW', 'zh-Hant'],
    ['zh-CN', 'zh-Hans'],
    ['zh-SG', 'zh-Hans'],
    ['zh-MY', 'zh-Hans'],
    ['zh-Hans', 'zh-Hans'],
    ['zh-Hans-CN', 'zh-Hans'],
    ['zh-Hans-HK', 'zh-Hans'],
    ['zh', 'zh-Hans'],
  ])('maps %s to %s', (tag, expected) => {
    expect(resolvePreferredLanguage(nav([tag]))).toBe(expected);
  });

  it('keeps Chinese ahead of a later English preference', () => {
    expect(resolvePreferredLanguage(nav(['zh-TW', 'en-US']))).toBe('zh-Hant');
    expect(resolvePreferredLanguage(nav(['zh-HK', 'en-US']))).toBe('zh-Hant');
    expect(resolvePreferredLanguage(nav(['zh-CN', 'en-US']))).toBe('zh-Hans');
  });

  it('keeps exact and base tag matching for other languages', () => {
    expect(resolvePreferredLanguage(nav(['pt-br']))).toBe('pt-BR');
    expect(resolvePreferredLanguage(nav(['es-CO', 'en-US']))).toBe('es');
    expect(resolvePreferredLanguage(nav(['ja-JP']))).toBe('ja');
    expect(resolvePreferredLanguage(nav(['sv-SE', 'de-AT', 'en-US']))).toBe(
      'de',
    );
  });

  it('returns undefined when no language is supported', () => {
    expect(resolvePreferredLanguage(nav(['ko-KR']))).toBeUndefined();
    expect(resolvePreferredLanguage(nav([]))).toBeUndefined();
  });

  it('falls back to navigator.language when languages is empty', () => {
    expect(resolvePreferredLanguage(nav([], 'zh-HK'))).toBe('zh-Hant');
  });
});
