import type { BestRecordDto } from '../types/dtos/core/records.dto';
import { RECORD_TYPE } from '../types/misc/core/record-type.enum';
import { T_95 } from './critical-model';
import { estimatePmax } from './pmax-model';

/**
 * Lower bound (seconds) of the CP/W' fit window: 5 min. Below, the W'/t
 * contribution becomes too small and short efforts (sprints) drag W' down —
 * the hyperbolic model is not valid there.
 */
export const MIN_FIT_DURATION_SECONDS = 300;

/**
 * Upper bound (seconds) of the CP/W' fit window: 30 min. Beyond, long
 * "endurance" bests (1 h, 2 h) are not maximal and bias CP.
 *
 * The 5-30 min window was validated empirically (December 2026 calibration):
 * it matches both the 20 min best and the real W' use in a race. Fitting on
 * the 20 min alone underestimates W'; the 5-30 min window anchors the fit on
 * the right region.
 */
export const MAX_FIT_DURATION_SECONDS = 1800;

/**
 * Minimum number of distinct bests in the fit window to attempt the 2-parameter
 * fit. Three durations for two parameters leave a single degree of freedom —
 * the 95% interval on CP reached ±95 W on real data (review #378). Four points
 * leave two.
 */
export const MIN_FIT_EFFORTS = 4;

/**
 * Minimum spread of the fit window, as max/min effort duration. Efforts packed
 * in a narrow band (e.g. all between 5 and 7 min) make the normal equations
 * ill-conditioned — the x = 1/t values barely move and the fitted slope is
 * noise. A 3× spread (a 5 min best plus one at 15 min or more) keeps the fit
 * anchored on both ends (review #378).
 */
export const MIN_SPREAD_RATIO = 3;

/**
 * CP / W' / Pmax ("3P") estimation from power bests, in the 2-parameter
 * Monod–Scherrer form: P(t) = CP + W'/t.
 *
 * - **CP / W'**: exact least-squares fit (2×2 normal equations, no dependency)
 *   on the POWER bests of the 5–30 min window, deduplicated per duration
 *   (best value kept). 95% confidence intervals via Student's law (ddl = n−2),
 *   same table as `criticalFit`.
 * - **Pmax**: delegated to `estimatePmax` (best power ≤ 60 s) — NOT a joint 3P
 *   fit, so CP/W' do not move (see `pmax-model`).
 *
 * The caller MUST pass **combined** outdoor + indoor/virtual records
 * (CYCLING + VIRTUAL_RIDE), best per duration (see `WbalService`).
 *
 * @returns CP (W), W' (J), Pmax (W, `null` when no best ≤ 60 s), the 95%
 *          interval half-widths and the efforts used — or `null` when the fit
 *          window holds fewer than `MIN_FIT_EFFORTS` distinct efforts, when
 *          their duration spread is below `MIN_SPREAD_RATIO`, or when the fit
 *          is not positive.
 */
export interface PowerEstimation {
  /** Critical power (CP), in watts */
  critical: number;
  /** Anaerobic reserve W', in joules */
  reserve: number;
  /** Estimated peak power (Pmax), in watts — `null` when no best ≤ 60 s */
  pmax: number | null;
  /** 95% interval half-width on CP, in watts */
  criticalMargin: number;
  /** 95% interval half-width on W', in joules */
  reserveMargin: number;
  /** POWER bests kept for the fit (5–30 min window), in seconds and watts */
  efforts: { seconds: number; watts: number }[];
}

/**
 * Estimates CP / W' / Pmax from power bests (see `PowerEstimation`).
 * Fit window 5–30 min; `null` when the window holds fewer than
 * `MIN_FIT_EFFORTS` distinct efforts, when their duration spread is below
 * `MIN_SPREAD_RATIO`, or when the fit is not positive.
 */
export function powerEstimation(
  records: BestRecordDto[],
): PowerEstimation | null {
  // POWER bests in the window, deduplicated per duration (best value kept).
  const byDuration = new Map<number, number>();
  for (const r of records) {
    if (r.type !== RECORD_TYPE.POWER) continue;
    if (r.duration == null) continue;
    if (!(r.value > 0)) continue;
    if (
      r.duration < MIN_FIT_DURATION_SECONDS ||
      r.duration > MAX_FIT_DURATION_SECONDS
    ) {
      continue;
    }
    const prev = byDuration.get(r.duration);
    if (prev === undefined || r.value > prev)
      byDuration.set(r.duration, r.value);
  }
  const efforts = [...byDuration.entries()]
    .map(([seconds, watts]) => ({ seconds, watts }))
    .sort((a, b) => a.seconds - b.seconds);
  // Review #378: suggest nothing rather than a number with a ±95 W interval —
  // too few distinct efforts, or efforts too close in duration, make the
  // 2-parameter fit unreliable.
  if (efforts.length < MIN_FIT_EFFORTS) return null;
  const spread = efforts[efforts.length - 1].seconds / efforts[0].seconds;
  if (spread < MIN_SPREAD_RATIO) return null;

  // Exact 2P fit by normal equations: P = CP + W'·(1/t), x = 1/t.
  const n = efforts.length;
  let sx = 0;
  let sxx = 0;
  let sy = 0;
  let sxy = 0;
  for (const e of efforts) {
    const x = 1 / e.seconds;
    sx += x;
    sxx += x * x;
    sy += e.watts;
    sxy += x * e.watts;
  }
  const det = n * sxx - sx * sx;
  if (!(det > 0)) return null;
  const reserve = (n * sxy - sx * sy) / det; // W' (slope)
  const critical = (sy - reserve * sx) / n; // CP (intercept)
  if (!(critical > 0) || !(reserve > 0)) return null;

  // 95% intervals (Student, ddl = n−2): Var(CP) = s²·Σx²/det, Var(W') = s²·n/det.
  let ssr = 0;
  for (const e of efforts) {
    const predicted = critical + reserve / e.seconds;
    ssr += (e.watts - predicted) ** 2;
  }
  const s2 = ssr / (n - 2);
  const t = T_95[Math.min(n - 3, T_95.length - 1)];
  const criticalMargin = t * Math.sqrt((s2 * sxx) / det);
  const reserveMargin = t * Math.sqrt((s2 * n) / det);

  // Pmax: best short power (≤ 60 s), no joint fit.
  const pmax = estimatePmax(records);

  return {
    critical,
    reserve,
    pmax,
    criticalMargin,
    reserveMargin,
    efforts,
  };
}
