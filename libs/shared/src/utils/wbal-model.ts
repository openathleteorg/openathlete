/**
 * W'bal (W-prime balance) — native OpenAthlete computation.
 *
 * The W'bal model tracks the anaerobic work reserve (W') available during an
 * effort: it drains when power exceeds critical power (CP) and recharges when
 * power is below CP.
 *
 * Model (differential — the one Intervals.icu and AdaptiveRide use):
 *   - drain    (P >= CP):  wbal -= (P - CP) * dt   (linear, exact)
 *   - recharge (P <  CP):  wbal = W' - (W' - wbal) * exp(-(CP - P) * dt / W')
 *     (exact exponential solution, independent of the step size)
 *   - wbal bounded to [0, W'], starting full (wbal = W').
 *   - a missing sample (null) leaves wbal where it was: neither effort nor
 *     recovery was measured.
 *
 * The recharge term is proportional to the remaining margin (W' - wbal), which
 * gives an exponential recharge with time constant tau = W' / (CP - P).
 * A sampling interval > 15 s is treated as a pause: the sample's power covers
 * only 15 s, the rest counted at 0 W (MAX_SAMPLE_HOLD, modeled on record.ts).
 *
 * Skiba et al. (2015, Eur J Appl Physiol 115(4):703-713,
 * doi:10.1007/s00421-014-3050-3) differential model, preferred over the
 * integral model of Skiba et al. (2012): single-pass, step-size independent.
 */
/** W'bal curve, in joules per sample. */
export type WbalStream = number[];

/**
 * Maximum number of seconds a sample's power is applied for. Beyond that the
 * interval is a pause or signal loss: the excess counts at 0 W (recovery).
 * Modeled on MAX_SAMPLE_HOLD in record.ts.
 */
const MAX_SAMPLE_HOLD = 15;

/** Bounds wbal to [0, wPrime]. */
function clampWb(wb: number, wPrime: number): number {
  return wb < 0 ? 0 : wb > wPrime ? wPrime : wb;
}

/**
 * Applies a power segment `power` for `dt` seconds to the W'bal. Drain
 * (P >= CP) is linear and exact; recharge (P < CP) is the exact exponential,
 * independent of the step size. Does not clamp the result (see clampWb).
 */
function applySegment(
  wb: number,
  power: number,
  dt: number,
  cp: number,
  wPrime: number,
): number {
  if (dt <= 0) return wb;
  const delta = cp - power;
  if (delta > 0) {
    return wPrime - (wPrime - wb) * Math.exp((-delta * dt) / wPrime);
  }
  return wb + delta * dt;
}

/**
 * Computes the W'bal curve for a power stream.
 *
 * @param watts  Power samples (W), typically 1 Hz.
 * @param cp     Critical power (W) — asymptote of the power-duration hyperbola.
 * @param wPrime W' reserve (J), the total anaerobic capacity above CP.
 * @param times  Optional timestamps (seconds, monotonic). When provided, the
 *               elapsed time between samples drives the update (variable
 *               sampling); otherwise a uniform 1 s step is assumed. An
 *               interval > 15 s is treated as a pause: the power covers only
 *               15 s, the rest counted at 0 W (recovery).
 * @returns      W'bal (J) per sample, bounded to [0, wPrime].
 * @throws TypeError when CP or W' is invalid (non-finite, or W' <= 0).
 */
export function wbalStream(
  watts: readonly (number | null)[],
  cp: number,
  wPrime: number,
  times?: readonly number[],
): WbalStream {
  if (!Number.isFinite(cp)) {
    throw new TypeError('wbalStream: CP must be a finite number');
  }
  if (!Number.isFinite(wPrime) || wPrime <= 0) {
    throw new TypeError("wbalStream: W' must be a positive finite number");
  }

  const n = watts.length;
  const out: WbalStream = new Array<number>(n);
  let wb = wPrime; // full reserve at the start

  for (let i = 0; i < n; i++) {
    const p = watts[i];
    const rawDt = times && i > 0 ? Math.max(0, times[i] - times[i - 1]) : 1;
    // MAX_SAMPLE_HOLD: a sample's power covers at most 15 s; a longer interval
    // is a pause/signal loss, the excess counted at 0 W (recovery).
    const holdDt = Math.min(rawDt, MAX_SAMPLE_HOLD);
    if (p !== null) {
      wb = clampWb(applySegment(wb, p, holdDt, cp, wPrime), wPrime);
    }
    const coastDt = rawDt - holdDt;
    if (coastDt > 0) {
      wb = clampWb(applySegment(wb, 0, coastDt, cp, wPrime), wPrime);
    }
    out[i] = wb;
  }

  return out;
}

/**
 * Time to empty (seconds) if the current power is held.
 * Returns Infinity when P <= CP (no depletion), otherwise wbal / (P - CP).
 * This is the "time before exhaustion" indicator AdaptiveRide displays.
 */
export function wbalTimeToEmpty(
  wbal: number,
  power: number,
  cp: number,
): number {
  const surplus = power - cp;
  if (surplus <= 0) return Number.POSITIVE_INFINITY;
  return Math.max(0, wbal) / surplus;
}

/**
 * W'bal parameters (CP and W'), entered by the athlete.
 */
export interface WbalParameters {
  /** Critical power CP (W) — asymptote of the power-duration hyperbola. */
  cp: number;
  /** W' reserve (J) — anaerobic capacity above CP. */
  wPrime: number;
}
