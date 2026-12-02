import { m } from '@/paraglide/messages';
import {
  FormStatus,
  formStatusTextClass,
  getFormStatus,
} from '@/utils/training-form';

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
export type AtlStatus = 'below_ctl' | 'in_line' | 'above_ctl';

/** One day of the athlete's history */
export interface CtlSample {
  date: Date;
  ctl: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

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

  const samples = history
    .filter(({ ctl }) => Number.isFinite(ctl))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const first = samples.findIndex(({ ctl }) => ctl > 0);
  if (first === -1) return null;

  const sinceFirstLoad = samples.slice(first);
  const spanDays =
    Math.round(
      (sinceFirstLoad[sinceFirstLoad.length - 1].date.getTime() -
        sinceFirstLoad[0].date.getTime()) /
        DAY_MS,
    ) + 1;
  if (spanDays < CTL_MIN_HISTORY_DAYS) return null;

  const below = sinceFirstLoad.filter(({ ctl }) => ctl < currentCtl).length;
  const equal = sinceFirstLoad.filter(({ ctl }) => ctl === currentCtl).length;
  const percentile = (below + equal / 2) / sinceFirstLoad.length;

  if (percentile < CTL_BELOW_USUAL_PERCENTILE) return 'below_usual';
  if (percentile > CTL_NEAR_HIGH_PERCENTILE) return 'near_high';
  return 'mid_range';
}

const ATL_STATUS_BY_FORM: Record<FormStatus, AtlStatus> = {
  overtraining: 'above_ctl',
  optimal: 'in_line',
  detraining: 'below_ctl',
};

/**
 * Reads ATL against the athlete's own CTL, with the thresholds the form (TSB)
 * already uses (the API's training status): no new constant.
 */
export function getAtlStatus(atl: number, ctl: number): AtlStatus | null {
  if (!Number.isFinite(atl) || !Number.isFinite(ctl) || ctl <= 0) return null;
  return ATL_STATUS_BY_FORM[getFormStatus(ctl - atl)];
}

export const ctlStatusLabel: Record<CtlStatus, () => string> = {
  below_usual: m.ctl_status_below_usual,
  mid_range: m.ctl_status_mid_range,
  near_high: m.ctl_status_near_high,
};

export const atlStatusLabel: Record<AtlStatus, () => string> = {
  below_ctl: m.atl_status_below_ctl,
  in_line: m.atl_status_in_line,
  above_ctl: m.atl_status_above_ctl,
};

/** The form label's colours only, none is new. Mid-range keeps the default. */
export const ctlStatusTextClass: Record<CtlStatus, string | undefined> = {
  below_usual: formStatusTextClass.detraining,
  mid_range: undefined,
  near_high: formStatusTextClass.optimal,
};

/** The colour of the form status that gives the same reading */
export const atlStatusTextClass: Record<AtlStatus, string> = {
  below_ctl: formStatusTextClass.detraining,
  in_line: formStatusTextClass.optimal,
  above_ctl: formStatusTextClass.overtraining,
};
