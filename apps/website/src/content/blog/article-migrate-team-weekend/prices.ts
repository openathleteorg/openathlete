import { supporterPriceVars } from '@/lib/supporter-prices';
import type { SupportedLocale } from '@/utils/locales';

export const PLACEMENT = 'blog_migrate_team_weekend';

/** Coach plan figures, from the same constants as the pricing page */
export function articlePrices(locale: SupportedLocale) {
  return supporterPriceVars(locale);
}
