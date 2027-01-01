import { describe, expect, it } from 'vitest';

import { wbalStream, wbalTimeToEmpty } from './wbal-model';

describe('wbalStream', () => {
  const CP = 270;
  const WP = 20000; // 20 kJ

  it('starts full and drains above CP', () => {
    // 100 W above CP for 60 s => ~6000 J spent
    const out = wbalStream(new Array(60).fill(CP + 100), CP, WP);
    expect(out[0]).toBeCloseTo(WP - 100, 0); // first sample already applied
    expect(out[59]).toBeCloseTo(WP - 60 * 100, 0);
  });

  it("recharges below CP, asymptotically toward W'", () => {
    // empty the reserve, then recover at low power
    const watts = [
      ...new Array(60).fill(CP + 200),
      ...new Array(600).fill(CP - 100),
    ];
    const out = wbalStream(watts, CP, WP);
    const drained = out[59];
    expect(drained).toBeLessThan(WP);
    expect(out[659]).toBeGreaterThan(drained); // recovery raises wbal
    expect(out[659]).toBeLessThanOrEqual(WP);
  });

  it('clamps at 0 (never negative) during supra-CP holding', () => {
    const out = wbalStream(new Array(200).fill(CP + 400), CP, WP);
    expect(out[199]).toBe(0);
    expect(out.every((v) => v >= 0)).toBe(true);
  });

  it("recovery never exceeds W'", () => {
    const watts = [
      ...new Array(30).fill(CP + 300),
      ...new Array(300).fill(CP - 200),
    ];
    const out = wbalStream(watts, CP, WP);
    expect(Math.max(...out)).toBeLessThanOrEqual(WP);
  });

  it("time-to-empty = W'/(P-CP)", () => {
    // P = CP + 200 => TTE = 20000/200 = 100 s
    const out = wbalStream(new Array(120).fill(CP + 200), CP, WP);
    const emptyIdx = out.findIndex((v) => v === 0);
    expect(emptyIdx).toBeGreaterThanOrEqual(99);
    expect(emptyIdx).toBeLessThanOrEqual(101);
  });

  it('handles variable sampling via times', () => {
    // 2 s steps: 60 samples at CP+100
    const n = 60;
    const times = Array.from({ length: n }, (_, i) => i * 2);
    const out = wbalStream(new Array(n).fill(CP + 100), CP, WP, times);
    // i=0 => dt=1, then 59 intervals of 2 s => (1 + 59*2) s at 100 W above
    expect(out[n - 1]).toBeCloseTo(WP - (1 + 59 * 2) * 100, -2);
  });

  it('step-independent exact recovery: one 10 s step = ten 1 s steps', () => {
    // the same recovery (CP-100, delta=100) as one 10 s step or ten 1 s steps
    // — the exact exponential solution gives the same result (Euler would not)
    const drain = new Array(60).fill(CP + 200); // 60 s above CP => WP - 12000
    const drainTimes = Array.from({ length: 60 }, (_, i) => i); // 0..59
    // A: a single 10 s step (times[60] = 69 => dt = 10, < 15 so no hold)
    const a = wbalStream([...drain, CP - 100], CP, WP, [...drainTimes, 69]);
    // B: ten 1 s steps (times 60..69)
    const b = wbalStream([...drain, ...new Array(10).fill(CP - 100)], CP, WP, [
      ...drainTimes,
      ...Array.from({ length: 10 }, (_, k) => 60 + k),
    ]);
    expect(a[60]).toBeCloseTo(b[69], 6);
  });

  it('a gap > 15 s: 15 s held at the last power, then the rest at 0 W', () => {
    // i=0: CP+200 (1 s drain) => wbal = WP - 200
    // i=1: after a 61 s gap (times[1]=61), watts=CP+200 (drain)
    //   => 15 s of held drain, then 46 s at 0 W (recovery) => wbal recovers
    //   above a pure drain
    const out = wbalStream([CP + 200, CP + 200], CP, WP, [0, 61]);
    const pureDrain15 = WP - 200 - 15 * 200; // after 15 s drain, no coast
    expect(out[1]).toBeGreaterThan(pureDrain15);
  });

  it('exact recovery value: 60 s equals sixty 1 s steps and four 15 s steps', () => {
    // Drain 60 s above CP => wbal = WP - 12000. Recovery at CP - 100 for 60 s
    // has the closed form W' - (W' - wbal0) * exp(-delta * dt / W'), whatever
    // the sampling: sixty 1 s steps, four chained 15 s steps (MAX_SAMPLE_HOLD)
    // and the closed form all give the same value (review point 6).
    const drain = new Array(60).fill(CP + 200);
    const drainTimes = Array.from({ length: 60 }, (_, i) => i); // 0..59
    const delta = 100;
    const wb0 = WP - 60 * 200;
    const exact = WP - (WP - wb0) * Math.exp((-delta * 60) / WP);
    // A: sixty 1 s samples (times 60..119)
    const a = wbalStream(
      [...drain, ...new Array(60).fill(CP - delta)],
      CP,
      WP,
      [...drainTimes, ...Array.from({ length: 60 }, (_, k) => 60 + k)],
    );
    // B: four chained 15 s samples (times 74, 89, 104, 119 — dt = 15 each
    // measured from the previous sample, drain ending at t = 59)
    const b = wbalStream(
      [...drain, CP - delta, CP - delta, CP - delta, CP - delta],
      CP,
      WP,
      [...drainTimes, 74, 89, 104, 119],
    );
    expect(a[119]).toBeCloseTo(exact, 6);
    expect(b[63]).toBeCloseTo(exact, 6);
    expect(a[119]).toBeCloseTo(b[63], 6);
  });

  it('gap after a hard effort: 15 s hold at the last power, then the rest at 0 W', () => {
    // 60 s hard (CP + 200) => wbal = 8000 J, then a 121 s gap (sample at
    // t = 180 still reading CP + 200): 15 s held drain, then 106 s at 0 W
    // (recovery). The old linear step would have drained the whole reserve
    // during the pause (review point 1).
    const drain = new Array(60).fill(CP + 200);
    const times = Array.from({ length: 60 }, (_, i) => i); // 0..59
    const out = wbalStream([...drain, CP + 200], CP, WP, [...times, 180]);
    const wbAfterDrain = WP - 60 * 200; // 8000
    const wbAfterHold = wbAfterDrain - 15 * 200; // 5000
    const coast = 121 - 15; // 106 s at 0 W
    const expected = WP - (WP - wbAfterHold) * Math.exp((-CP * coast) / WP);
    expect(out[60]).toBeCloseTo(expected, 6);
    expect(out[60]).toBeGreaterThan(wbAfterHold); // the coast recharges
    expect(out[60]).toBeGreaterThan(0); // not clamped to empty during the pause
    expect(out[60]).toBeLessThanOrEqual(WP);
  });

  it('holds the reserve over missing samples', () => {
    const out = wbalStream([CP + 100, null, null, CP + 100], CP, WP);
    expect(out).toEqual([WP - 100, WP - 100, WP - 100, WP - 200]);
  });

  it("throws a TypeError on invalid CP or W'", () => {
    expect(() => wbalStream([200], Number.NaN, WP)).toThrow(TypeError);
    expect(() => wbalStream([200], CP, 0)).toThrow(TypeError);
    expect(() => wbalStream([200], CP, -5)).toThrow(TypeError);
  });
});

describe('wbalTimeToEmpty', () => {
  it('returns Infinity when P <= CP', () => {
    expect(wbalTimeToEmpty(10000, 250, 270)).toBe(Number.POSITIVE_INFINITY);
    expect(wbalTimeToEmpty(10000, 270, 270)).toBe(Number.POSITIVE_INFINITY);
  });

  it('returns wbal/(P-CP) above CP', () => {
    expect(wbalTimeToEmpty(20000, 470, 270)).toBeCloseTo(100, 6); // 20000/200
    expect(wbalTimeToEmpty(6000, 370, 270)).toBeCloseTo(60, 6); // 6000/(370-270) = 60 s
  });
});
