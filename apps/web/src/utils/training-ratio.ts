import { m } from '@/paraglide/messages';

import { AcRatioZone } from '@openathlete/shared';

export const acRatioLabel: Record<AcRatioZone, () => string> = {
  low: m.ac_ratio_low,
  optimal: m.ac_ratio_optimal,
  caution: m.ac_ratio_caution,
  high: m.ac_ratio_high,
};

export const acRatioTextClass: Record<AcRatioZone, string> = {
  low: 'text-blue-600 dark:text-blue-400',
  optimal: 'text-green-600 dark:text-green-400',
  caution: 'text-amber-600 dark:text-amber-400',
  high: 'text-red-600 dark:text-red-400',
};

/** Solid colours for a small status dot */
export const acRatioDotClass: Record<AcRatioZone, string> = {
  low: 'bg-blue-500',
  optimal: 'bg-green-500',
  caution: 'bg-amber-500',
  high: 'bg-red-500',
};

/** The ratio with the two decimals the zones are drawn on: "1.25" */
export const formatAcRatio = (ratio: number) => ratio.toFixed(2);
