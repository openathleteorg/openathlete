import { describe, expect, it } from 'vitest';

import type { BestRecordDto } from '../types/dtos/core/records.dto';
import { RECORD_TYPE } from '../types/misc/core/record-type.enum';
import { powerEstimation } from './power-estimation';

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
const heartrate = (duration: number, bpm: number): BestRecordDto => ({
  ...base,
  type: RECORD_TYPE.HEARTRATE,
  distance: null,
  duration,
  value: bpm,
});

describe('powerEstimation', () => {
  // Bests réels décembre 2026 (fenêtre 5–30 min) : 5', 10', 20', 30'.
  const rodolpheBests = [
    power(300, 316.9),
    power(600, 277),
    power(1200, 266.1),
    power(1800, 259.7),
  ];

  it('récupère une courbe synthétique exacte P = 250 + 22000/t', () => {
    const synthetic = [300, 600, 900, 1200, 1800].map((t) =>
      power(t, 250 + 22000 / t),
    );
    const est = powerEstimation(synthetic)!;
    expect(est.critical).toBeCloseTo(250, 6);
    expect(est.reserve).toBeCloseTo(22000, 2);
    expect(est.criticalMargin).toBeGreaterThanOrEqual(0);
    expect(est.reserveMargin).toBeGreaterThanOrEqual(0);
  });

  it('fit les bests réels 5–30 min ≈ CP 247 W / W′ ≈ 20,4 kJ (golden déc. 2026)', () => {
    const est = powerEstimation(rodolpheBests)!;
    expect(est.critical).toBeCloseTo(247.3, 0);
    expect(est.reserve).toBeCloseTo(20400, -2);
  });

  it('donne des IC 95 % honnêtes et resserrés (CP ± ~14 W, W′ ± ~7 kJ)', () => {
    const est = powerEstimation(rodolpheBests)!;
    // La critique « ±95 W » visait 3 efforts ; ici 4 efforts => IC serré.
    expect(est.criticalMargin).toBeCloseTo(13.7, 0);
    expect(est.reserveMargin).toBeCloseTo(7080, -2);
    expect(est.criticalMargin).toBeLessThan(50);
  });

  it('ignore les efforts hors fenêtre 5–30 min (sprint 60 s, 1 h)', () => {
    const mixed = [power(60, 900), ...rodolpheBests, power(3600, 254.2)];
    const est = powerEstimation(mixed)!;
    expect(est.efforts.map((e) => e.seconds)).toEqual([300, 600, 1200, 1800]);
    // Le fit est identique sans les hors-fenêtre.
    const plain = powerEstimation(rodolpheBests)!;
    expect(est.critical).toBeCloseTo(plain.critical, 6);
    expect(est.reserve).toBeCloseTo(plain.reserve, 6);
  });

  it('dédoublonne par durée en gardant la meilleure valeur', () => {
    const dupes = [
      power(1200, 260),
      power(1200, 266.1),
      power(300, 316.9),
      power(600, 277),
    ];
    const est = powerEstimation(dupes)!;
    expect(est.efforts).toHaveLength(3);
    expect(est.efforts.find((e) => e.seconds === 1200)?.watts).toBe(266.1);
  });

  it('combine le Pmax (best ≤ 60 s) sans inclusion dans le fit CP/W′', () => {
    const withShort = [power(5, 946.4), ...rodolpheBests];
    const est = powerEstimation(withShort)!;
    expect(est.pmax).toBeCloseTo(946.4, 1);
    // CP/W' inchangés vs sans le sprint (le Pmax ne les fait pas bouger).
    const plain = powerEstimation(rodolpheBests)!;
    expect(est.critical).toBeCloseTo(plain.critical, 6);
    expect(est.reserve).toBeCloseTo(plain.reserve, 6);
  });

  it('renvoie pmax null sans aucun best ≤ 60 s', () => {
    const est = powerEstimation(rodolpheBests)!;
    expect(est.pmax).toBeNull();
  });

  it('renvoie null avec moins de 3 bests dans la fenêtre', () => {
    expect(powerEstimation([power(300, 316.9), power(600, 277)])).toBeNull();
    expect(powerEstimation([])).toBeNull();
    expect(
      powerEstimation([heartrate(300, 150), heartrate(600, 155)]),
    ).toBeNull();
  });

  it('ignore les records non-puissance et les valeurs ≤ 0', () => {
    const mixed = [
      heartrate(300, 150),
      power(300, 0),
      power(600, -5),
      ...rodolpheBests,
    ];
    const est = powerEstimation(mixed)!;
    expect(est.efforts.map((e) => e.seconds)).toEqual([300, 600, 1200, 1800]);
  });

  it('renvoie null si le fit donne CP ou W′ non positifs', () => {
    // Puissance croissante avec la durée => W' (pente) négatif => guard.
    const increasing = [power(300, 200), power(600, 250), power(1200, 300)];
    expect(powerEstimation(increasing)).toBeNull();
  });
});
