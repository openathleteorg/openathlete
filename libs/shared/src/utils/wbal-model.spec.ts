import { describe, expect, it } from 'vitest';

import type { BestRecordDto } from '../types/dtos/core/records.dto';
import { RECORD_TYPE } from '../types/misc/core/record-type.enum';
import { SPORT_TYPE } from '../types/misc/core/sport-type.enum';
import {
  estimateWbalParameters,
  wbalStream,
  wbalTimeToEmpty,
} from './wbal-model';

const base = {
  recordId: 1,
  date: new Date(),
  eventId: null,
  activityName: null,
};
const power = (duration: number, watts: number): BestRecordDto => ({
  ...base,
  type: RECORD_TYPE.POWER,
  distance: null,
  duration,
  value: watts,
});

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

describe('estimateWbalParameters', () => {
  // Bests combinés outdoor+virtuel, fenêtre soutenue 5–20 min
  const sustainedBests = [
    power(300, 333.6),
    power(600, 311.3),
    power(1200, 285.0),
  ];

  it("estime CP ≈ 267 W et W' ≈ 22,5 kJ sur la fenêtre 5–20 min", () => {
    const p = estimateWbalParameters(sustainedBests, SPORT_TYPE.CYCLING)!;
    expect(p.cp).toBeCloseTo(267, 0);
    expect(p.wPrime).toBeCloseTo(22500, -2);
    expect(p.efforts).toBe(3);
  });

  it('exclut les efforts plus courts que 5 min (pollués par le Pmax)', () => {
    const withShort = [power(120, 374.6), ...sustainedBests];
    const p = estimateWbalParameters(withShort, SPORT_TYPE.CYCLING)!;
    expect(p.efforts).toBe(3); // les 2 min sont exclus
  });

  it('exclut les durées plus longues que 20 min (distortion de la régression)', () => {
    const withLong = [...sustainedBests, power(3600, 255.4)];
    const p = estimateWbalParameters(withLong, SPORT_TYPE.CYCLING)!;
    expect(p.efforts).toBe(3); // la 1 h est exclue
  });

  it('renvoie null avec moins de 3 efforts soutenus', () => {
    const two = [power(300, 333.6), power(600, 311.3)];
    expect(estimateWbalParameters(two, SPORT_TYPE.CYCLING)).toBeNull();
  });

  it('fournit une marge de confiance positive', () => {
    const p = estimateWbalParameters(sustainedBests, SPORT_TYPE.CYCLING)!;
    expect(p.margin).toBeGreaterThan(0);
  });
});
