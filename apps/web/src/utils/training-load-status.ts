import { m } from '@/paraglide/messages';

/** How far back the athlete's own range is read */
export const CTL_LOOKBACK_MONTHS = 12;

/** Below six weeks of data there is no range to read the CTL against */
export const CTL_MIN_HISTORY_DAYS = 42;

/**
 * Where today's CTL sits among the athlete's own days. These two cut-offs are
 * a presentation choice (the bottom and top fifth of the athlete's range),
 * not physiological thresholds.
 */
export const CTL_BELOW_USUAL_PERCENTILE = 0.2;
export const CTL_NEAR_HIGH_PERCENTILE = 0.8;

export type CtlStatus = 'below_usual' | 'mid_range' | 'near_high';

/** One day of the athlete's history */
export interface CtlSample {
  date: Date;
  ctl: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The finite samples in date order, from the first load on */
function loadHistory(history: CtlSample[]): CtlSample[] {
  const samples = history
    .filter(({ ctl }) => Number.isFinite(ctl))
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const first = samples.findIndex(({ ctl }) => ctl > 0);
  return first === -1 ? [] : samples.slice(first);
}

/**
 * Whether the CTL has had six weeks, counted in days from the first load, to
 * build up. Before that it starts from zero, so any ratio against it only
 * reflects the account's age.
 */
export function hasChronicHistory(history: CtlSample[]): boolean {
  const sinceFirstLoad = loadHistory(history);
  if (sinceFirstLoad.length === 0) return false;
  const spanDays =
    Math.round(
      (sinceFirstLoad[sinceFirstLoad.length - 1].date.getTime() -
        sinceFirstLoad[0].date.getTime()) /
        DAY_MS,
    ) + 1;
  return spanDays >= CTL_MIN_HISTORY_DAYS;
}

/**
 * Reads today's CTL against the athlete's own history. No fixed TRIMP
 * thresholds: a CTL of 60 means something else for each athlete.
 *
 * - The days before the first load do not count, as an empty history before
 *   the first session would make any CTL look high.
 * - Six weeks are needed, counted in days from the first load (not in
 *   entries, which may only cover the days with a session): otherwise null.
 * - The percentile counts ties for half, so a flat history reads mid-range.
 */
export function getCtlStatus(
  currentCtl: number,
  history: CtlSample[],
): CtlStatus | null {
  if (!Number.isFinite(currentCtl)) return null;

  const sinceFirstLoad = loadHistory(history);
  if (!hasChronicHistory(sinceFirstLoad)) return null;

  const below = sinceFirstLoad.filter(({ ctl }) => ctl < currentCtl).length;
  const equal = sinceFirstLoad.filter(({ ctl }) => ctl === currentCtl).length;
  const percentile = (below + equal / 2) / sinceFirstLoad.length;

  if (percentile < CTL_BELOW_USUAL_PERCENTILE) return 'below_usual';
  if (percentile > CTL_NEAR_HIGH_PERCENTILE) return 'near_high';
  return 'mid_range';
}

export const ctlStatusLabel: Record<CtlStatus, () => string> = {
  below_usual: m.ctl_status_below_usual,
  mid_range: m.ctl_status_mid_range,
  near_high: m.ctl_status_near_high,
};
