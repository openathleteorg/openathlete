/**
 * DFA alpha-1 (aerobic stability) computed natively from Garmin FIT HRV data.
 *
 * Source of truth: the validated reference algorithm in
 * `/opt/mcp/Fit_Dfa/fit_merger_dfa.py` (Python, production). This TypeScript
 * port was validated bit-for-bit against that pipeline on 2026-12-17:
 * max abs diff 5.9e-8 over 4123/4123 records on activity 23881181559
 * (MATCH float32). See `Sous-Projets/openathlete-spike-fit-etendu.md`.
 *
 * Key validated detail: the production pipeline uses `stepS = 20` (window
 * endpoints every 20 s), NOT 1 s. Using 1 s produces a MISMATCH. The default
 * here is 20 to stay faithful to the oracle.
 *
 * Why this is native to OpenAthlete: Garmin watches already record beat-to-beat
 * RR intervals in every FIT file (`hrvMesgs`). The `@garmin/fitsdk` decoder
 * returns them even with `includeUnknownData: false` — no decode-flag change
 * needed. OpenAthlete computes alpha-1 once at import (≈0.5 s/activity) and
 * stores it as a stream channel, so no external Connect IQ app (AlphaHRV) and
 * no upstream preprocessing pipeline are required.
 */

export interface DfaAlpha1Options {
  /** Rolling window duration in seconds (default 120). */
  windowS?: number;
  /** Window endpoint spacing in seconds (default 20 — validated prod value). */
  stepS?: number;
  /** Minimum DFA regression box size (default 4). */
  boxMin?: number;
  /** Maximum DFA regression box size (default 16). */
  boxMax?: number;
  /** Artifact threshold as a fraction of the local median (default 0.05 = 5%). */
  artifactThreshold?: number;
  /** Number of surrounding beats for the local median (default 91). */
  artifactWindow?: number;
}

export interface DfaAlpha1Series {
  /** Per-record alpha-1, aligned with the input record timestamps. */
  alpha1: Array<number | null>;
  /** Per-record artifact percentage, aligned with the record timestamps. */
  artifacts: Array<number | null>;
  /** Per-record RRa1 ratio (1/sqrt(beats in window)), aligned. */
  rra1: Array<number | null>;
}

/** Minimal shape of a decoded FIT `hrv` message we consume. */
export interface HrvMessageLike {
  /** RR intervals in SECONDS (may contain nulls); Garmin writes them here. */
  time?: Array<number | null> | null;
}

const DEFAULTS = {
  windowS: 120,
  stepS: 20,
  boxMin: 4,
  boxMax: 16,
  artifactThreshold: 0.05,
  artifactWindow: 91,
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
 * @param options window/step/box/artifact parameters (defaults = validated prod).
 */
export function computeDfaAlpha1(
  hrvMesgs: Array<HrvMessageLike> | undefined | null,
  recordTimestamps: Array<Date | number>,
  options: DfaAlpha1Options = {},
): DfaAlpha1Series {
  const { windowS, stepS, boxMin, boxMax, artifactThreshold, artifactWindow } =
    { ...DEFAULTS, ...options };

  const empty: DfaAlpha1Series = {
    alpha1: new Array(recordTimestamps.length).fill(null),
    artifacts: new Array(recordTimestamps.length).fill(null),
    rra1: new Array(recordTimestamps.length).fill(null),
  };

  const rrMs = extractRrIntervalsMs(hrvMesgs);
  if (rrMs.length === 0 || recordTimestamps.length === 0) return empty;

  const { corrected, flags } = detectAndCorrectArtifacts(
    rrMs,
    artifactThreshold,
    artifactWindow,
  );

  // Cumulative time (seconds) at the end of each RR interval.
  const cum = new Array<number>(corrected.length);
  let cumAcc = 0;
  for (let i = 0; i < corrected.length; i++) {
    cumAcc += corrected[i] / 1000;
    cum[i] = cumAcc;
  }
  const totalTime = cum[cum.length - 1];

  // Rolling windows; key = window END time (seconds from first RR).
  const dfaByTime = new Map<
    number,
    { alpha1: number | null; artifacts: number; rra1: number } | null
  >();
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

  for (let ws = 0; ws + windowS <= totalTime + 1.0; ws += stepS) {
    const we = ws + windowS;
    const i0 = lowerBound(ws);
    const i1 = lowerBound(we + 1e-9); // inclusive of cum === we
    const len = i1 - i0;
    if (len < 50) {
      dfaByTime.set(we, null);
      continue;
    }
    const winRr = corrected.slice(i0, i1);
    const winFlags = flags.slice(i0, i1);
    const alpha1 = dfaAlpha1ForWindow(winRr, boxMin, boxMax);
    const artifacts = (winFlags.filter(Boolean).length / len) * 100;
    const rra1 = 1 / Math.sqrt(len);
    dfaByTime.set(we, { alpha1, artifacts, rra1 });
  }

  if (dfaByTime.size === 0) return empty;
  const endpoints = [...dfaByTime.keys()].sort((a, b) => a - b);

  // Record timestamps relative to the first record (seconds).
  const toSeconds = (t: Date | number): number =>
    (t instanceof Date ? t.getTime() : t) / 1000;
  const t0 = toSeconds(recordTimestamps[0]);
  const tsRel = recordTimestamps.map((t) => toSeconds(t) - t0);

  const alpha1: Array<number | null> = new Array(tsRel.length);
  const artifacts: Array<number | null> = new Array(tsRel.length);
  const rra1: Array<number | null> = new Array(tsRel.length);

  for (let i = 0; i < tsRel.length; i++) {
    const ts = tsRel[i];
    // Nearest window endpoint within `windowS` (faithful to the reference).
    let best: number | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const ep of endpoints) {
      const d = Math.abs(ep - ts);
      if (d < bestDist) {
        bestDist = d;
        best = ep;
      }
    }
    if (best === null || bestDist > windowS) {
      alpha1[i] = null;
      artifacts[i] = null;
      rra1[i] = null;
      continue;
    }
    const entry = dfaByTime.get(best);
    alpha1[i] = entry?.alpha1 ?? null;
    artifacts[i] = entry?.artifacts ?? null;
    rra1[i] = entry?.rra1 ?? null;
  }

  return { alpha1, artifacts, rra1 };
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
