/**
 * TSB below which recent load is well above fitness.
 *
 * A convention to describe the curve, not a validated limit: TSB alone does
 * not diagnose overreaching. -20 keeps the former -10 with the corrected time
 * constants (CTL 42 days, ATL 7 days): on a steady ramp TSB is proportional to
 * their gap, 35 days against 17.5 before.
 */
export const TSB_OVERREACHING_THRESHOLD = -20;

/**
 * TSB above which recent load is well below fitness. A convention as well,
 * not a sign of detraining by itself: a taper gets there too.
 */
export const TSB_DETRAINING_THRESHOLD = 25;

export type FormZone = 'fatigue' | 'balanced' | 'fresh';

/** The zone of the training status for a form (TSB = CTL - ATL) */
export function formZone(tsb: number): FormZone {
  if (tsb < TSB_OVERREACHING_THRESHOLD) return 'fatigue';
  if (tsb > TSB_DETRAINING_THRESHOLD) return 'fresh';
  return 'balanced';
}

/**
 * Acute:chronic ratio (ATL / CTL) below which recent load is well under what
 * the athlete is used to. A convention taken from the acute:chronic workload
 * literature, not a validated limit.
 */
export const AC_RATIO_LOW_THRESHOLD = 0.8;

/** Ratio above which load is ramping up faster than the athlete adapts */
export const AC_RATIO_CAUTION_THRESHOLD = 1.3;

/** Ratio above which the ramp-up is steep: the usual "high risk" line */
export const AC_RATIO_HIGH_THRESHOLD = 1.5;

export type AcRatioZone = 'low' | 'optimal' | 'caution' | 'high';

/**
 * The acute:chronic ratio (ATL / CTL), rounded to the two decimals people
 * read, so that the zone matches the number shown. Null without a fitness to
 * compare to: no CTL, or none above zero.
 */
export function acuteChronicRatio(atl: number, ctl: number): number | null {
  if (!Number.isFinite(atl) || !Number.isFinite(ctl) || ctl <= 0) return null;
  return Math.round((atl / ctl) * 100) / 100;
}

/** The zone of an acute:chronic ratio */
export function acRatioZone(ratio: number): AcRatioZone {
  if (ratio < AC_RATIO_LOW_THRESHOLD) return 'low';
  if (ratio > AC_RATIO_HIGH_THRESHOLD) return 'high';
  if (ratio > AC_RATIO_CAUTION_THRESHOLD) return 'caution';
  return 'optimal';
}

/**
 * The scale pain is stored on: 0 (none) to 1 (severe), as the injury agent
 * extracts it. People read it out of 10.
 */
export const PAIN_SCORE_MAX = 1;

/** A stored pain score (0-1) as people read it, a whole number out of 10 */
export const painOutOf10 = (painScore: number) =>
  Math.round(Math.min(Math.max(painScore, 0), PAIN_SCORE_MAX) * 10);
