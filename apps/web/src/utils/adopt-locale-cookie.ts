// Imported first by main.tsx: runs before any module reads the locale
import { defineCustomClientStrategy } from '@/paraglide/runtime';

import { instanceDefaultLocale } from './instance-locale';
import { adoptLegacyLocaleCookie, noteLocaleOrigin } from './locale-cookie';
import { resolvePreferredLanguage } from './preferred-language';

if (typeof document !== 'undefined') {
  adoptLegacyLocaleCookie(document);
  noteLocaleOrigin(document);
  defineCustomClientStrategy('custom-preferred-language', {
    getLocale: () => resolvePreferredLanguage(navigator),
    // Explicit choices belong to the cookie/storage strategies.
    setLocale: () => {},
  });
  defineCustomClientStrategy('custom-instance-default', {
    getLocale: () => instanceDefaultLocale(document),
    // Explicit choices belong to the cookie/storage strategies, not the fallback.
    setLocale: () => {},
  });
}
