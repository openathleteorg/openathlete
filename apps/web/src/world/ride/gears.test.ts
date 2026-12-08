import { describe, expect, it } from 'vitest';

import {
  GEAR_COUNT,
  NEUTRAL_GEAR,
  gearRatio,
  geared,
  simulatedForce,
} from './gears';

const flat = {
  windSpeedMs: 0,
  gradePercent: 0,
  crr: 0.004,
  windResistanceKgM: 0.5 * 1.2 * 0.32,
};

describe('virtual gears', () => {
  it('leaves the neutral gear as the trainer was', () => {
    expect(gearRatio(NEUTRAL_GEAR)).toBe(1);
    expect(geared(flat, NEUTRAL_GEAR)).toEqual(flat);
  });

  it('spans a road bike, small gears for the steepest climbs', () => {
    expect(gearRatio(1)).toBeLessThan(0.55);
    expect(gearRatio(GEAR_COUNT)).toBeGreaterThan(2);
    for (let g = 2; g <= GEAR_COUNT; g += 1)
      expect(gearRatio(g)).toBeGreaterThan(gearRatio(g - 1));
    // Out of range: the end gears
    expect(gearRatio(99)).toBe(gearRatio(GEAR_COUNT));
  });

  it('asks the legs for the power a real gear would at the same cadence', () => {
    // At the flywheel's 9 m/s, a gear s times bigger turns the virtual
    // wheel at 9·s m/s: the power is the road's at that speed
    const v = 9;
    for (const gear of [6, 16, 20])
      for (const grade of [0, 3, 6]) {
        const road = { ...flat, gradePercent: grade };
        const s = gearRatio(gear);
        const real = simulatedForce(road, v * s) * v * s;
        const trainer = simulatedForce(geared(road, gear), v) * v;
        expect(Math.abs(trainer - real) / real).toBeLessThan(0.02);
      }
  });

  it('makes shifting up harder and down easier', () => {
    const climb = { ...flat, gradePercent: 5 };
    const force = (gear: number) => simulatedForce(geared(climb, gear), 9);
    expect(force(14)).toBeGreaterThan(force(12));
    expect(force(10)).toBeLessThan(force(12));
  });
});
