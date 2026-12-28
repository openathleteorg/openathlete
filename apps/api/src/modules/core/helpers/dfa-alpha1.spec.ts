import {
  buildDfaAlpha1Channel,
  computeDfaAlpha1,
  detectAndCorrectArtifacts,
  dfaAlpha1ForWindow,
  extractRrIntervalsMs,
  extractRrWithAnchors,
} from './dfa-alpha1';

/** Deterministic pseudo-random generator (no dependency on Math.random). */
const makeRng = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
};

/** Realistic-ish RR series: ~0.7 s (≈85 bpm) with bounded jitter, in seconds. */
const realisticRrSeconds = (beats: number, seed = 42): number[] => {
  const rng = makeRng(seed);
  const out: number[] = [];
  for (let i = 0; i < beats; i++) {
    out.push(0.7 + (rng() - 0.5) * 0.06); // 0.67–0.73 s
  }
  return out;
};

/** Wrap an RR-seconds series into the hrv message shape the parser decodes. */
const asHrvMesgs = (rrSeconds: number[], perMsg = 5) => {
  const msgs: Array<{ time: Array<number | null> }> = [];
  for (let i = 0; i < rrSeconds.length; i += perMsg) {
    const chunk = rrSeconds.slice(i, i + perMsg);
    const padded: Array<number | null> = [...chunk];
    while (padded.length < perMsg) padded.push(null);
    msgs.push({ time: padded });
  }
  return msgs;
};

/**
 * Builds anchored hrv messages (anchorMs = the record timestamp each batch was
 * decoded at) with an optional real-time gap (sensor dropout) inserted after the
 * message starting at `gapAfterBeat`. Returns the messages plus the gap's
 * real-time span and total real-time duration so tests can assert which records
 * fall inside the dropout.
 */
const asAnchoredHrvMesgsWithGap = (
  rrSeconds: number[],
  opts: {
    perMsg?: number;
    gapAfterBeat?: number;
    gapMs?: number;
    baseMs?: number;
  } = {},
) => {
  const {
    perMsg = 5,
    gapAfterBeat,
    gapMs = 30_000,
    baseMs = 1_700_000_000_000,
  } = opts;
  const msgs: Array<{ time: Array<number | null>; anchorMs?: number | null }> =
    [];
  const anchorsMs: number[] = [];
  let t = 0;
  for (let i = 0; i < rrSeconds.length; i += perMsg) {
    const chunk = rrSeconds.slice(i, i + perMsg);
    const padded: Array<number | null> = [...chunk];
    while (padded.length < perMsg) padded.push(null);
    msgs.push({ time: padded, anchorMs: baseMs + t });
    anchorsMs.push(baseMs + t);
    t += chunk.reduce((a, b) => a + b, 0) * 1000;
    if (gapAfterBeat !== undefined && i === gapAfterBeat) t += gapMs;
  }
  const gapIdx = gapAfterBeat !== undefined ? gapAfterBeat / perMsg : -1;
  const hasGap = gapIdx >= 0 && gapIdx + 1 < anchorsMs.length;
  return {
    msgs,
    baseMs,
    totalRealMs: t,
    gapStartMs: hasGap ? anchorsMs[gapIdx] : null,
    gapEndMs: hasGap ? anchorsMs[gapIdx + 1] : null,
  };
};

describe('extractRrIntervalsMs', () => {
  it('flattens hrv messages, scales seconds to ms, drops nulls and non-positive', () => {
    const msgs = [
      { time: [0.5, null, 0.6] },
      { time: [0.7, -0.1, 0] },
      { time: null },
      {},
    ];
    expect(extractRrIntervalsMs(msgs)).toEqual([500, 600, 700]);
  });

  it('returns an empty array for missing/empty input', () => {
    expect(extractRrIntervalsMs(undefined)).toEqual([]);
    expect(extractRrIntervalsMs(null)).toEqual([]);
    expect(extractRrIntervalsMs([])).toEqual([]);
    expect(extractRrIntervalsMs([{ time: null }, {}])).toEqual([]);
  });
});

describe('extractRrWithAnchors', () => {
  it('returns per-RR anchors plus message index spans', () => {
    const { rr, anchors, msgStarts, msgEnds } = extractRrWithAnchors([
      { time: [0.8, 0.8, 0.8], anchorMs: 1000 },
      { time: [0.8, 0.8], anchorMs: 2000 },
      { time: null },
    ]);
    expect(rr).toEqual([800, 800, 800, 800, 800]);
    expect(anchors).toEqual([1000, 1000, 1000, 2000, 2000]);
    expect(msgStarts).toEqual([0, 3]);
    expect(msgEnds).toEqual([3, 5]);
  });

  it('defaults anchorMs to null when the message carries no anchor', () => {
    const { anchors } = extractRrWithAnchors([{ time: [0.8, 0.8] }]);
    expect(anchors).toEqual([null, null]);
  });

  it('drops null and non-positive RR slots', () => {
    const { rr, anchors, msgStarts, msgEnds } = extractRrWithAnchors([
      { time: [0.5, null, -0.2, 0], anchorMs: 5000 },
    ]);
    expect(rr).toEqual([500]);
    expect(anchors).toEqual([5000]);
    expect(msgStarts).toEqual([0]);
    expect(msgEnds).toEqual([1]);
  });
});

describe('detectAndCorrectArtifacts', () => {
  it('flags a RR spike far below the local median and pulls it toward neighbours', () => {
    // 100 beats at 0.7 s, one artifact at index 50 (0.2 s = 200 ms).
    const rr = Array.from({ length: 100 }, () => 700);
    rr[50] = 200;
    const { corrected, flags } = detectAndCorrectArtifacts(rr);
    expect(flags[50]).toBe(true);
    expect(flags.filter(Boolean)).toHaveLength(1);
    // Corrected toward the mean of neighbours (both 700) → back to 700.
    expect(corrected[50]).toBeCloseTo(700, 6);
    expect(corrected.every((v) => v === 700)).toBe(true);
  });

  it('leaves a smooth series untouched', () => {
    const rr = realisticRrSeconds(200).map((v) => v * 1000);
    const { flags } = detectAndCorrectArtifacts(rr);
    expect(flags.filter(Boolean)).toHaveLength(0);
  });

  it('handles an empty series', () => {
    const { corrected, flags } = detectAndCorrectArtifacts([]);
    expect(corrected).toEqual([]);
    expect(flags).toEqual([]);
  });
});

describe('dfaAlpha1ForWindow', () => {
  it('returns null when the window is smaller than the minimum box', () => {
    expect(dfaAlpha1ForWindow([700, 700, 700])).toBeNull();
  });

  it('returns a finite value for a window with enough beats', () => {
    const rr = realisticRrSeconds(300).map((v) => v * 1000);
    const alpha = dfaAlpha1ForWindow(rr);
    expect(alpha).not.toBeNull();
    expect(Number.isFinite(alpha as number)).toBe(true);
  });

  it('is deterministic for identical input', () => {
    const rr = realisticRrSeconds(300).map((v) => v * 1000);
    expect(dfaAlpha1ForWindow(rr)).toBe(dfaAlpha1ForWindow(rr));
  });
});

describe('computeDfaAlpha1', () => {
  it('returns an all-null series when there is no HRV data', () => {
    const timestamps = [0, 1000, 2000];
    const result = computeDfaAlpha1([], timestamps);
    expect(result.alpha1).toEqual([null, null, null]);
    expect(result.artifacts).toEqual([null, null, null]);
  });

  it('returns an all-null series when there are no records', () => {
    const result = computeDfaAlpha1(asHrvMesgs(realisticRrSeconds(200)), []);
    expect(result.alpha1).toEqual([]);
  });

  it('aligns the output 1:1 with the record timestamps', () => {
    const rr = realisticRrSeconds(700); // ≈490 s
    const timestamps = Array.from({ length: 490 }, (_, i) => i * 1000);
    const result = computeDfaAlpha1(asHrvMesgs(rr), timestamps);
    expect(result.alpha1).toHaveLength(490);
    expect(result.artifacts).toHaveLength(490);
  });

  it('computes plausible alpha-1 values for a realistic series', () => {
    const rr = realisticRrSeconds(900); // ≈630 s, enough for many 120 s windows
    const timestamps = Array.from({ length: 620 }, (_, i) => i * 1000);
    const result = computeDfaAlpha1(asHrvMesgs(rr), timestamps);
    const values = result.alpha1.filter((v): v is number => v !== null);
    expect(values.length).toBeGreaterThan(0);
    for (const v of values) {
      expect(Number.isFinite(v)).toBe(true);
      // DFA alpha-1 for HRV lives in a broad band; the oracle match (5.9e-8)
      // is the correctness proof — this guards against blow-ups / NaN.
      expect(v).toBeGreaterThan(-1);
      expect(v).toBeLessThan(3);
    }
  });

  it('returns nulls when no window reaches 50 beats', () => {
    // 30 beats at 0.7 s = 21 s — shorter than the 120 s window needs.
    const rr = realisticRrSeconds(30);
    const timestamps = [0, 1000, 2000];
    const result = computeDfaAlpha1(asHrvMesgs(rr), timestamps);
    expect(result.alpha1.every((v) => v === null)).toBe(true);
  });

  it('is deterministic for identical input', () => {
    const rr = realisticRrSeconds(700);
    const timestamps = Array.from({ length: 490 }, (_, i) => i * 1000);
    const a = computeDfaAlpha1(asHrvMesgs(rr), timestamps);
    const b = computeDfaAlpha1(asHrvMesgs(rr), timestamps);
    expect(a.alpha1).toEqual(b.alpha1);
  });

  it('accepts Date timestamps', () => {
    const rr = realisticRrSeconds(700);
    const base = Date.UTC(2026, 11, 17, 12, 0, 0);
    const dates = Array.from(
      { length: 490 },
      (_, i) => new Date(base + i * 1000),
    );
    const result = computeDfaAlpha1(asHrvMesgs(rr), dates);
    expect(result.alpha1).toHaveLength(490);
  });
});

describe('computeDfaAlpha1 — anchored timestamps & gap handling', () => {
  const buildGapCase = (
    opts: { gapAfterBeat?: number; gapMs?: number } = {},
  ) => {
    const rr = realisticRrSeconds(400); // ~280 s of RR
    const { msgs, gapStartMs, gapEndMs, totalRealMs, baseMs } =
      asAnchoredHrvMesgsWithGap(rr, { perMsg: 5, ...opts });
    const timestamps = Array.from(
      { length: Math.floor(totalRealMs / 1000) + 1 },
      (_, i) => baseMs + i * 1000,
    );
    return { msgs, timestamps, gapStartMs, gapEndMs };
  };

  it('nulls every record inside a detected real-time gap', () => {
    const { msgs, timestamps, gapStartMs, gapEndMs } = buildGapCase({
      gapAfterBeat: 200,
      gapMs: 30_000,
    });
    expect(gapStartMs).not.toBeNull();
    const result = computeDfaAlpha1(msgs, timestamps);
    expect(result.alpha1).toHaveLength(timestamps.length);
    let nulled = 0;
    for (let r = 0; r < timestamps.length; r++) {
      const ts = timestamps[r];
      if (ts >= gapStartMs! && ts <= gapEndMs!) {
        expect(result.alpha1[r]).toBeNull();
        nulled++;
      }
    }
    expect(nulled).toBeGreaterThan(0);
  });

  it('keeps computing values outside the gap (anchored placement works)', () => {
    const { msgs, timestamps, gapStartMs, gapEndMs } = buildGapCase({
      gapAfterBeat: 200,
      gapMs: 30_000,
    });
    const result = computeDfaAlpha1(msgs, timestamps);
    const outsideNonNull = result.alpha1.filter((v, r) => {
      const ts = timestamps[r];
      const inGap = gapStartMs != null && ts >= gapStartMs && ts <= gapEndMs!;
      return !inGap && v !== null;
    });
    expect(outsideNonNull.length).toBeGreaterThan(0);
  });

  it('cuts the gap instead of smearing it (legacy cumulative clock drifts)', () => {
    const { msgs, timestamps, gapStartMs, gapEndMs } = buildGapCase({
      gapAfterBeat: 200,
      gapMs: 30_000,
    });
    const anchored = computeDfaAlpha1(msgs, timestamps);
    const legacy = computeDfaAlpha1(
      msgs.map((m) => ({ time: m.time })),
      timestamps,
    );
    const inGap = (ts: number) =>
      gapStartMs != null && ts >= gapStartMs && ts <= gapEndMs!;
    for (let r = 0; r < timestamps.length; r++) {
      if (inGap(timestamps[r])) expect(anchored.alpha1[r]).toBeNull();
    }
    // The legacy path cannot see the dropout and keeps assigning values across
    // the discontinuity — exactly the temporal drift Tristan flagged.
    const legacyGapValues = legacy.alpha1.filter(
      (_, r) => inGap(timestamps[r]) && legacy.alpha1[r] !== null,
    );
    expect(legacyGapValues.length).toBeGreaterThan(0);
  });
});

describe('buildDfaAlpha1Channel', () => {
  it('returns undefined when there is no HRV data', () => {
    const channel = buildDfaAlpha1Channel([], [0, 1000, 2000]);
    expect(channel).toBeUndefined();
  });

  it('returns a per-record channel when HRV is present', () => {
    const rr = realisticRrSeconds(700);
    const timestamps = Array.from({ length: 490 }, (_, i) => i * 1000);
    const channel = buildDfaAlpha1Channel(asHrvMesgs(rr), timestamps);
    expect(channel).toHaveLength(490);
    expect(channel!.some((v) => v !== null)).toBe(true);
  });

  it('returns undefined when no value could be computed', () => {
    const rr = realisticRrSeconds(30); // too few beats
    const channel = buildDfaAlpha1Channel(asHrvMesgs(rr), [0, 1000]);
    expect(channel).toBeUndefined();
  });
});
