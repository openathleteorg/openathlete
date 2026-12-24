import { describe, expect, it } from 'vitest';

import { wbalStream, wbalTimeToEmpty } from './wbal-model';

describe('wbalStream', () => {
  const CP = 270;
  const WP = 20000; // 20 kJ

  it('part de réserve pleine et se vide au-dessus de CP', () => {
    // 100 W au-dessus de CP pendant 60 s => ~6000 J dépensés
    const out = wbalStream(new Array(60).fill(CP + 100), CP, WP);
    expect(out[0]).toBeCloseTo(WP - 100, 0); // premier échantillon déjà appliqué
    expect(out[59]).toBeCloseTo(WP - 60 * 100, 0);
  });

  it("se recharge sous CP, de façon asymptotique vers W'", () => {
    // vider la réserve puis récupérer à basse puissance
    const watts = [
      ...new Array(60).fill(CP + 200),
      ...new Array(600).fill(CP - 100),
    ];
    const out = wbalStream(watts, CP, WP);
    const drained = out[59];
    expect(drained).toBeLessThan(WP);
    expect(out[659]).toBeGreaterThan(drained); // la récupération augmente wbal
    expect(out[659]).toBeLessThanOrEqual(WP);
  });

  it('se borne à 0 (ne passe jamais négatif) en sustentation supra-CP', () => {
    const out = wbalStream(new Array(200).fill(CP + 400), CP, WP);
    expect(out[199]).toBe(0);
    expect(out.every((v) => v >= 0)).toBe(true);
  });

  it("la récupération ne dépasse jamais W'", () => {
    const watts = [
      ...new Array(30).fill(CP + 300),
      ...new Array(300).fill(CP - 200),
    ];
    const out = wbalStream(watts, CP, WP);
    expect(Math.max(...out)).toBeLessThanOrEqual(WP);
  });

  it("temps-avant-épuisement = W'/(P-CP)", () => {
    // P = CP + 200 => TTE = 20000/200 = 100 s
    const out = wbalStream(new Array(120).fill(CP + 200), CP, WP);
    const emptyIdx = out.findIndex((v) => v === 0);
    expect(emptyIdx).toBeGreaterThanOrEqual(99);
    expect(emptyIdx).toBeLessThanOrEqual(101);
  });

  it('gère un échantillonnage variable via times', () => {
    // pas de 2 s : 60 échantillons à CP+100
    const n = 60;
    const times = Array.from({ length: n }, (_, i) => i * 2);
    const out = wbalStream(new Array(n).fill(CP + 100), CP, WP, times);
    // i=0 => dt=1, puis 59 intervalles de 2 s => (1 + 59*2) s à 100 W au-dessus
    expect(out[n - 1]).toBeCloseTo(WP - (1 + 59 * 2) * 100, -2);
  });

  it('récupération exacte indépendante du pas : 1 pas de 10 s = 10 pas de 1 s', () => {
    // même récup (CP-100, delta=100) en 1 pas de 10 s ou 10 pas de 1 s — la
    // solution exponentielle exacte donne le même résultat (l'Euler, non)
    const drain = new Array(60).fill(CP + 200); // 60 s au-dessus de CP => wbal = WP - 12000
    const drainTimes = Array.from({ length: 60 }, (_, i) => i); // 0..59
    // A : une seule étape de 10 s (times[60] = 69 => dt = 10, < 15 donc pas de hold)
    const a = wbalStream([...drain, CP - 100], CP, WP, [...drainTimes, 69]);
    // B : dix étapes de 1 s (times 60..69)
    const b = wbalStream([...drain, ...new Array(10).fill(CP - 100)], CP, WP, [
      ...drainTimes,
      ...Array.from({ length: 10 }, (_, k) => 60 + k),
    ]);
    expect(a[60]).toBeCloseTo(b[69], 6);
  });

  it('un gap > 15 s : puissance tenue 15 s puis le reste compté à 0 W', () => {
    // i=0 : CP+200 (drain 1 s) => wbal = WP - 200
    // i=1 : après un gap de 61 s (times[1]=61), watts=CP+200 (drain)
    //   => hold 15 s de drain, puis 46 s à 0 W (récup) => wbal remonte au-dessus d'un drain pur
    const out = wbalStream([CP + 200, CP + 200], CP, WP, [0, 61]);
    const pureDrain15 = WP - 200 - 15 * 200; // wbal après 15 s de drain sans coast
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

  it("lève une TypeError sur CP ou W' invalide", () => {
    expect(() => wbalStream([200], Number.NaN, WP)).toThrow(TypeError);
    expect(() => wbalStream([200], CP, 0)).toThrow(TypeError);
    expect(() => wbalStream([200], CP, -5)).toThrow(TypeError);
  });
});

describe('wbalTimeToEmpty', () => {
  it('renvoie Infinity quand P <= CP', () => {
    expect(wbalTimeToEmpty(10000, 250, 270)).toBe(Number.POSITIVE_INFINITY);
    expect(wbalTimeToEmpty(10000, 270, 270)).toBe(Number.POSITIVE_INFINITY);
  });

  it('renvoie wbal/(P-CP) au-dessus de CP', () => {
    expect(wbalTimeToEmpty(20000, 470, 270)).toBeCloseTo(100, 6); // 20000/200
    expect(wbalTimeToEmpty(6000, 370, 270)).toBeCloseTo(60, 6); // 6000/(370-270) = 60 s
  });
});
