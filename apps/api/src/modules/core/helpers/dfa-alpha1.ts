/**
 * DFA alpha-1 (aerobic stability) computed natively from Garmin FIT HRV data.
 *
 * Method: the short-term scaling exponent of detrended fluctuation analysis,
 * used as an HRV biomarker of exercise intensity. Source: Rogers et al. (2021),
 * "A New Detection Method Defining the Aerobic Threshold for Endurance Exercise
 * and Training Prescription Based on Fractal Correlation Properties of Heart
 * Rate Variability" (Front. Physiol., doi 10.3389/fphys.2020.596567). Rogers
 * specifies the regression box range (4–16 beats) and the interpretation bands
 * used here: alpha-1 > 0.75 ≈ aerobic (easy, above the VT1/LT1 threshold),
 * 0.5–0.75 ≈ the aerobic–anaerobic transition, < 0.5 ≈ anti-correlated
 * (anaerobic).
 *
 * Correctness: the 120 s window and the 5 % artifact-rejection threshold are
 * conventions of the reference DFA alpha-1 implementation this port was
 * validated against — an internal validation artifact, intentionally unnamed and
 * not a publication — not values from Rogers. The port reproduces it to float32
 * precision (max absolute diff < 1e-7 across thousands of records). `stepS = 20`
 * (window endpoints every 20 s, heavy overlap) is also part of that reference
 * configuration — a 1 s stride does not reproduce it — and is tunable per call.
 *
 * Why this is native to OpenAthlete: Garmin watches already record beat-to-beat
 * RR intervals in every FIT file (`hrvMesgs`). The `@garmin/fitsdk` decoder
 * returns them even with `includeUnknownData: false` — no decode-flag change
 * needed. OpenAthlete computes alpha-1 once at import (≈0.5 s/activity) and
 * stores it as a stream channel, so no external Connect IQ app and no upstream
 * preprocessing pipeline are required.
 */

export interface DfaAlpha1Options {
  /** Rolling window duration in seconds (default 120). */
  windowS?: number;
  /** Window endpoint spacing in seconds (default 20 — heavy overlap; the reference stride, tunable per call). */
  stepS?: number;
  /** Minimum DFA regression box size (default 4). */
  boxMin?: number;
  /** Maximum DFA regression box size (default 16). */
  boxMax?: number;
  /** Artifact threshold as a fraction of the local median (default 0.05 = 5%). */
  artifactThreshold?: number;
  /** Number of surrounding beats for the local median (default 91). */
  artifactWindow?: number;
  /**
   * Max missing time (seconds) tolerated at an hrv-message boundary before it is
   * flagged as a recording gap (default 5). Gaps are cut out: windows straddling a
   * gap are nulled and records inside a gap span get no value, so a sensor dropout
   * never smears alpha-1 across the discontinuity.
   */
  maxGapS?: number;
}

export interface DfaAlpha1Series {
  /** Per-record alpha-1, aligned with the input record timestamps. */
  alpha1: Array<number | null>;
  /** Per-record artifact percentage, aligned with the record timestamps. */
  artifacts: Array<number | null>;
}

/** Minimal shape of a decoded FIT `hrv` message we consume. */
export interface HrvMessageLike {
  /** RR intervals in SECONDS (may contain nulls); Garmin writes them here. */
  time?: Array<number | null> | null;
  /**
   * Epoch ms of the last `record` message preceding this hrv message in the FIT
   * stream. A FIT `hrv` message carries no timestamp of its own, so the parser
   * anchors it to the preceding record. This rebuilds a drift-free real-time axis
   * (the cumulative-RR clock silently lags after a recording gap) and lets us detect
   * dropouts. Optional: when absent, `computeDfaAlpha1` falls back to the legacy
   * cumulative-clock mapping (no gap handling).
   */
  anchorMs?: number | null;
}

const DEFAULTS = {
  windowS: 120,
  stepS: 20,
  boxMin: 4,
  boxMax: 16,
  artifactThreshold: 0.05,
  artifactWindow: 91,
  maxGapS: 5,
};

const mean = (values: number[]): number =>
  values.reduce((sum, v) => sum + v, 0) / values.length;

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  return n % 2 === 0
    ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2
    : sorted[(n - 1) / 2];
};

/**
 * Flatten decoded `hrv` messages into RR intervals in MILLISECONDS.
 * Drops null/undefined/non-positive entries (Garmin pads RR slots with nulls).
 */
export function extractRrIntervalsMs(
  hrvMesgs: Array<HrvMessageLike> | undefined | null,
): number[] {
  if (!hrvMesgs || hrvMesgs.length === 0) return [];
  const rrMs: number[] = [];
  for (const msg of hrvMesgs) {
    const times = msg?.time;
    if (!times) continue;
    for (const t of times) {
      if (t !== null && t !== undefined && t > 0) {
        rrMs.push(t * 1000);
      }
    }
  }
  return rrMs;
}

/**
 * Like {@link extractRrIntervalsMs} but ALSO returns, per RR, the epoch-ms anchor of
 * the hrv message it came from, plus the [start, end) RR-index span of every hrv
 * message. Anchors rebuild a real-time axis; message spans let the caller null DFA
 * windows that straddle a recording gap. Messages whose RR slots are all empty are
 * skipped (they contribute no beat and no span).
 */
export function extractRrWithAnchors(
  hrvMesgs: Array<HrvMessageLike> | undefined | null,
): {
  rr: number[];
  anchors: Array<number | null>;
  msgStarts: number[];
  msgEnds: number[];
} {
  const rr: number[] = [];
  const anchors: Array<number | null> = [];
  const msgStarts: number[] = [];
  const msgEnds: number[] = [];
  if (!hrvMesgs || hrvMesgs.length === 0) {
    return { rr, anchors, msgStarts, msgEnds };
  }
  for (const msg of hrvMesgs) {
    const times = msg?.time;
    if (!times) continue;
    const start = rr.length;
    const anchor = msg.anchorMs ?? null;
    for (const t of times) {
      if (t !== null && t !== undefined && t > 0) {
        rr.push(t * 1000);
        anchors.push(anchor);
      }
    }
    if (rr.length > start) {
      msgStarts.push(start);
      msgEnds.push(rr.length);
    }
  }
  return { rr, anchors, msgStarts, msgEnds };
}

/**
 * Detect and correct artifacts in RR intervals (milliseconds).
 * Faithful port of `detect_and_correct_artifacts`: compare each RR to the local
 * median of surrounding beats (computed on the ORIGINAL series); if the
 * deviation exceeds `artifactThreshold` × median, flag it and replace with the
 * mean of the (already corrected) neighbours.
 */
export function detectAndCorrectArtifacts(
  rrMs: number[],
  threshold = DEFAULTS.artifactThreshold,
  windowSize = DEFAULTS.artifactWindow,
): { corrected: number[]; flags: boolean[] } {
  const n = rrMs.length;
  const corrected = rrMs.slice();
  const flags = new Array<boolean>(n).fill(false);
  if (n === 0) return { corrected, flags };
  const half = Math.floor(windowSize / 2);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - half);
    const end = Math.min(n, i + half + 1);
    const localMedian = median(rrMs.slice(start, end));
    if (Math.abs(rrMs[i] - localMedian) > threshold * localMedian) {
      flags[i] = true;
      if (i > 0 && i < n - 1) {
        corrected[i] = (corrected[i - 1] + corrected[i + 1]) / 2;
      } else if (i > 0) {
        corrected[i] = corrected[i - 1];
      } else if (i < n - 1) {
        corrected[i] = corrected[i + 1];
      }
    }
  }
  return { corrected, flags };
}

/** Least-squares linear fit (degree 1), equivalent to numpy.polyfit deg 1. */
function polyfit1(
  x: number[],
  y: number[],
): { slope: number; intercept: number } {
  const n = x.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += x[i];
    sy += y[i];
    sxx += x[i] * x[i];
    sxy += x[i] * y[i];
  }
  const denom = n * sxx - sx * sx;
  if (denom === 0) return { slope: 0, intercept: sy / n };
  const slope = (n * sxy - sx * sy) / denom;
  return { slope, intercept: (sy - slope * sx) / n };
}

/**
 * DFA alpha-1 for a single window of RR intervals (milliseconds).
 * Faithful port of `_dfa_alpha1`: integrate the mean-subtracted series, compute
 * the fluctuation function F(box) for box sizes `boxMin..boxMax` (both-end
 * offset averaging, per-segment linear detrend, RMS), then a log-log linear
 * regression whose slope is alpha-1. Returns null if fewer than 2 valid boxes.
 */
export function dfaAlpha1ForWindow(
  rrWindow: number[],
  boxMin = DEFAULTS.boxMin,
  boxMax = DEFAULTS.boxMax,
): number | null {
  const n = rrWindow.length;
  if (n < boxMin) return null;
  const m = mean(rrWindow);
  const y = new Array<number>(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += rrWindow[i] - m;
    y[i] = acc;
  }
  const boxes: number[] = [];
  const fValues: number[] = [];
  for (let b = boxMin; b <= boxMax; b++) {
    boxes.push(b);
    const nSeg = Math.floor(n / b);
    if (nSeg < 1) {
      fValues.push(Number.NaN);
      continue;
    }
    const allRms: number[] = [];
    for (const startOffset of [0, n - nSeg * b]) {
      const yTrunc = y.slice(startOffset, startOffset + nSeg * b);
      for (let seg = 0; seg < nSeg; seg++) {
        const segment = yTrunc.slice(seg * b, (seg + 1) * b);
        const xAxis = Array.from({ length: b }, (_, i) => i);
        const { slope, intercept } = polyfit1(xAxis, segment);
        let sumSq = 0;
        for (let i = 0; i < b; i++) {
          const d = segment[i] - (slope * i + intercept);
          sumSq += d * d;
        }
        allRms.push(Math.sqrt(sumSq / b));
      }
    }
    fValues.push(Math.sqrt(mean(allRms.map((r) => r * r))));
  }
  const validBoxes: number[] = [];
  const validF: number[] = [];
  for (let i = 0; i < boxes.length; i++) {
    if (!Number.isNaN(fValues[i]) && fValues[i] > 0) {
      validBoxes.push(boxes[i]);
      validF.push(fValues[i]);
    }
  }
  if (validBoxes.length < 2) return null;
  const { slope } = polyfit1(
    validBoxes.map((b) => Math.log(b)),
    validF.map((f) => Math.log(f)),
  );
  return slope;
}

/**
 * Compute the per-record DFA alpha-1 series from HRV messages + record
 * timestamps. This is the top-level entry point used by the FIT parser.
 *
 * @param hrvMesgs decoded FIT `hrv` messages (RR in the `time` field, seconds).
 * @param recordTimestamps one entry per activity record (Date or epoch ms);
 *   the output series is aligned 1:1 with this array.
 * @param options window/step/box/artifact parameters (defaults = reference configuration).
 */
export function computeDfaAlpha1(
  hrvMesgs: Array<HrvMessageLike> | undefined | null,
  recordTimestamps: Array<Date | number>,
  options: DfaAlpha1Options = {},
): DfaAlpha1Series {
  const {
    windowS,
    stepS,
    boxMin,
    boxMax,
    artifactThreshold,
    artifactWindow,
    maxGapS,
  } = { ...DEFAULTS, ...options };

  type Win = {
    we: number;
    alpha1: number | null;
    artifacts: number | null;
    realMs: number | null;
  };

  const empty: DfaAlpha1Series = {
    alpha1: new Array(recordTimestamps.length).fill(null),
    artifacts: new Array(recordTimestamps.length).fill(null),
  };

  const { rr, anchors, msgStarts, msgEnds } = extractRrWithAnchors(hrvMesgs);
  if (rr.length === 0 || recordTimestamps.length === 0) return empty;

  const { corrected, flags } = detectAndCorrectArtifacts(
    rr,
    artifactThreshold,
    artifactWindow,
  );

  // Cumulative beat clock (seconds from the first RR). Used ONLY to segment the RR
  // sequence into rolling windows — never to place values on the time axis, because
  // it silently lags real time after a recording gap (the dropped seconds never
  // enter the RR sum). Real-time placement uses the record anchors below instead.
  const cum = new Array<number>(corrected.length);
  let cumAcc = 0;
  for (let i = 0; i < corrected.length; i++) {
    cumAcc += corrected[i] / 1000;
    cum[i] = cumAcc;
  }
  const totalTime = cum[cum.length - 1];

  const lowerBound = (value: number): number => {
    let lo = 0;
    let hi = cum.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < value) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  // --- Recording-gap detection -------------------------------------------------
  // The record-anchor clock is immune to HRV dropouts; the cumulative-RR clock is
  // not. At each hrv-message boundary, missing time = realElapsed - rrElapsed. A
  // boundary whose missing time exceeds `maxGapS` is a dropout: its leading RR
  // bridges the gap, so any window containing that beat is invalid, and records
  // inside the gap span get no value.
  const hasAnchors = anchors.some((a) => a != null);
  const gapBeats = new Set<number>();
  const gapSpansMs: Array<[number, number]> = [];
  if (hasAnchors) {
    for (let k = 1; k < msgStarts.length; k++) {
      const aPrev = anchors[msgStarts[k - 1]];
      const aCur = anchors[msgStarts[k]];
      if (aPrev == null || aCur == null) continue;
      const realElapsedS = (aCur - aPrev) / 1000;
      const rrElapsedS = cum[msgEnds[k] - 1] - cum[msgEnds[k - 1] - 1];
      if (realElapsedS - rrElapsedS > maxGapS) {
        gapBeats.add(msgStarts[k]);
        gapSpansMs.push([aPrev, aCur]);
      }
    }
  }

  // --- Rolling DFA windows -----------------------------------------------------
  // Each window keeps its end time (cumulative clock), its alpha-1 / artifact value,
  // and a real-time anchor (epoch ms) so it can be placed on the record axis without
  // drift. Windows straddling a detected gap are computed as null.
  const wins: Win[] = [];

  for (let ws = 0; ws + windowS <= totalTime + 1.0; ws += stepS) {
    const we = ws + windowS;
    const i0 = lowerBound(ws);
    const i1 = lowerBound(we + 1e-9); // inclusive of cum === we
    const len = i1 - i0;

    // Real-time position: anchor of the window's last beat that carries one.
    let realMs: number | null = null;
    if (hasAnchors) {
      for (let b = i1 - 1; b >= i0; b--) {
        if (anchors[b] != null) {
          realMs = anchors[b];
          break;
        }
      }
    }

    if (len < 50) {
      wins.push({ we, alpha1: null, artifacts: null, realMs: null });
      continue;
    }

    let straddlesGap = false;
    for (const gb of gapBeats) {
      if (gb >= i0 && gb < i1) {
        straddlesGap = true;
        break;
      }
    }

    const winRr = corrected.slice(i0, i1);
    const winFlags = flags.slice(i0, i1);
    const alpha1 = straddlesGap
      ? null
      : dfaAlpha1ForWindow(winRr, boxMin, boxMax);
    const artifacts = straddlesGap
      ? null
      : (winFlags.filter(Boolean).length / len) * 100;
    wins.push({ we, alpha1, artifacts, realMs: straddlesGap ? null : realMs });
  }

  if (wins.length === 0) return empty;

  const alpha1: Array<number | null> = new Array(recordTimestamps.length);
  const artifacts: Array<number | null> = new Array(recordTimestamps.length);

  if (hasAnchors) {
    // Drift-free path: place each window on the real (record-anchor) time axis and
    // give every record the nearest valid window within `windowS`. The cumulative
    // clock is deliberately not used for placement, so a gap in the RR stream
    // cannot shift the whole downstream curve out of place.
    const recMs = recordTimestamps.map((t) =>
      t instanceof Date ? t.getTime() : t,
    );
    const usable: Array<{
      realMs: number;
      alpha1: number;
      artifacts: number;
    }> = [];
    for (const w of wins) {
      if (w.alpha1 != null && w.realMs != null) {
        usable.push({
          realMs: w.realMs,
          alpha1: w.alpha1,
          artifacts: w.artifacts ?? 0,
        });
      }
    }
    usable.sort((a, b) => a.realMs - b.realMs);

    for (let i = 0; i < recMs.length; i++) {
      const ts = recMs[i];
      // Records inside a detected gap span get no value (fail-safe).
      let inGap = false;
      for (const [g0, g1] of gapSpansMs) {
        if (ts >= g0 && ts <= g1) {
          inGap = true;
          break;
        }
      }
      if (inGap || usable.length === 0) {
        alpha1[i] = null;
        artifacts[i] = null;
        continue;
      }
      // Nearest usable window by real time (binary search over sorted realMs).
      let lo = 0;
      let hi = usable.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (usable[mid].realMs < ts) lo = mid + 1;
        else hi = mid;
      }
      let best = usable[lo];
      let bestDist = Math.abs(best.realMs - ts);
      if (lo > 0) {
        const d = Math.abs(usable[lo - 1].realMs - ts);
        if (d < bestDist) {
          bestDist = d;
          best = usable[lo - 1];
        }
      }
      if (lo < usable.length - 1) {
        const d = Math.abs(usable[lo + 1].realMs - ts);
        if (d < bestDist) {
          bestDist = d;
          best = usable[lo + 1];
        }
      }
      if (bestDist > windowS * 1000) {
        alpha1[i] = null;
        artifacts[i] = null;
      } else {
        alpha1[i] = best.alpha1;
        artifacts[i] = best.artifacts;
      }
    }
    return { alpha1, artifacts };
  }

  // --- Legacy path (no anchors): cumulative-clock mapping ----------------------
  // Faithful to the original/reference behaviour for callers that supply hrv
  // messages without record anchors (unit tests, non-Garmin sources). No gap
  // handling here — anchors are what enable drift-free placement + gap cutting.
  const toSeconds = (t: Date | number): number =>
    (t instanceof Date ? t.getTime() : t) / 1000;
  const t0 = toSeconds(recordTimestamps[0]);
  const tsRel = recordTimestamps.map((t) => toSeconds(t) - t0);

  for (let i = 0; i < tsRel.length; i++) {
    const ts = tsRel[i];
    // Nearest window endpoint within `windowS` (faithful to the reference).
    let bestW = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let w = 0; w < wins.length; w++) {
      const d = Math.abs(wins[w].we - ts);
      if (d < bestDist) {
        bestDist = d;
        bestW = w;
      }
    }
    if (bestW < 0 || bestDist > windowS) {
      alpha1[i] = null;
      artifacts[i] = null;
      continue;
    }
    alpha1[i] = wins[bestW].alpha1;
    artifacts[i] = wins[bestW].artifacts;
  }

  return { alpha1, artifacts };
}

/**
 * Convenience: build the `dfaAlpha1` stream channel from raw HRV messages.
 * Returns a per-record channel (aligned with `recordTimestamps`) ready to merge
 * into the stream, or undefined when no HRV data / no computable value exists
 * (so the channel is simply omitted, like GPS-free streams). Nulls inside the
 * channel mark records where alpha-1 could not be computed (too few beats).
 */
export function buildDfaAlpha1Channel(
  hrvMesgs: Array<HrvMessageLike> | undefined | null,
  recordTimestamps: Array<Date | number>,
  options?: DfaAlpha1Options,
): Array<number | null> | undefined {
  const rrMs = extractRrIntervalsMs(hrvMesgs);
  if (rrMs.length === 0) return undefined;
  const { alpha1 } = computeDfaAlpha1(hrvMesgs, recordTimestamps, options);
  // Only emit the channel when at least one value was computed.
  if (!alpha1.some((v) => v !== null)) return undefined;
  return alpha1;
}
