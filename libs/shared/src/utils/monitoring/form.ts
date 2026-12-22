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
 * The acute:chronic ratio (ATL / CTL), rounded to the two decimals people
 * read. Null without a fitness
 * to compare to: no CTL, or none above zero.
 */
export function acuteChronicRatio(atl: number, ctl: number): number | null {
  if (!Number.isFinite(atl) || !Number.isFinite(ctl) || ctl <= 0) return null;
  return Math.round((atl / ctl) * 100) / 100;
}

/**
 * The scale pain is stored on: 0 (none) to 1 (severe), as the injury agent
 * extracts it. People read it out of 10.
 */
export const PAIN_SCORE_MAX = 1;

/** The other scale: what athletes and the injury tools type, 0 to 10 */
export const PAIN_SCORE_OUT_OF_TEN = 10;

/** A stored pain score (0-1) as people read it, a whole number out of 10 */
export const painOutOf10 = (painScore: number) =>
  Math.round(Math.min(Math.max(painScore, 0), PAIN_SCORE_MAX) * 10);

/** A pain score typed out of 10, as the table stores it (0-1) */
export const painScoreFromOutOf10 = (outOfTen: number) =>
  Math.min(Math.max(outOfTen, 0), PAIN_SCORE_OUT_OF_TEN) /
  PAIN_SCORE_OUT_OF_TEN;
