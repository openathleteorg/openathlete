import {
  buildDfaAlpha1Channel,
  computeDfaAlpha1,
  detectAndCorrectArtifacts,
  dfaAlpha1ForWindow,
  extractRrIntervalsMs,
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
    expect(result.rra1).toEqual([null, null, null]);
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
    expect(result.rra1).toHaveLength(490);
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
