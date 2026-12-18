import { describe, expect, it } from 'vitest';

import { airDensity } from './air';
import {
  MARTIN_CRR_ASPHALT,
  type RiderSetup,
  effectiveMass,
  powerTerms,
  steadySpeed,
} from './cycling-model';
import { step } from './integrator';

describe('air density (ISA)', () => {
  // U.S. Standard Atmosphere 1976 tables, kg/m³
  it.each([
    [0, 1.225],
    [1000, 1.1117],
    [2000, 1.0066],
    [3000, 0.9093],
  ])('at %i m is %f', (altitude, density) => {
    expect(airDensity(altitude)).toBeCloseTo(density, 3);
  });

  it('falls as the air warms', () => {
    expect(airDensity(0, 30)).toBeLessThan(airDensity(0, 15));
  });
});

describe('Martin et al. (1998), Appendix I', () => {
  // The paper's worked example: 90 kg, CdA 0.2565 m² after the yaw
  // correction, ρ = 1.2234 kg/m³, 8.36 m/s on the ground into 10.91 m/s of
  // air, grade 0.003, 8.28 → 8.45 m/s over 56.42 s, Ec = 0.976, g = 9.81
  const rider: RiderSetup = {
    massKg: 90,
    cda: 0.2565,
    crr: MARTIN_CRR_ASPHALT,
    chainEfficiency: 0.976,
    gravity: 9.81,
  };
  const kinetic = (0.5 * effectiveMass(90) * (8.45 ** 2 - 8.28 ** 2)) / 56.42;
  const terms = powerTerms(
    8.36,
    rider,
    { grade: 0.003, airDensity: 1.2234, headwindMs: 10.91 - 8.36 },
    kinetic,
  );

  it.each([
    ['aerodynamic', 158.8],
    ['rolling', 23.6],
    ['bearings', 1.4],
    ['gravity', 22.1],
    ['kinetic', 2.3],
    ['net', 208.2],
    ['total', 213.3],
  ] as const)('gives the same %s power (%f W)', (term, watts) => {
    expect(terms[term]).toBeCloseTo(watts, 0);
  });
});

describe('steady speed', () => {
  const rider: RiderSetup = { massKg: 80, cda: 0.32, crr: 0.0032 };
  const flat = { grade: 0, airDensity: airDensity(0) };

  it('is the speed at which the model needs that power', () => {
    const v = steadySpeed(200, rider, flat);
    expect(powerTerms(v, rider, flat).total).toBeCloseTo(200, 3);
  });

  it('is slower uphill and for a heavier rider', () => {
    const v = steadySpeed(250, rider, flat);
    expect(steadySpeed(250, rider, { ...flat, grade: 0.08 })).toBeLessThan(v);
    expect(
      steadySpeed(250, { ...rider, massKg: 95 }, { ...flat, grade: 0.08 }),
    ).toBeLessThan(steadySpeed(250, rider, { ...flat, grade: 0.08 }));
  });

  it('is faster in a draft', () => {
    expect(
      steadySpeed(200, rider, { ...flat, dragFactor: 0.6 }),
    ).toBeGreaterThan(steadySpeed(200, rider, flat));
  });
});

describe('integrator', () => {
  const rider: RiderSetup = { massKg: 80, cda: 0.32, crr: 0.0032 };
  const flat = { grade: 0, airDensity: airDensity(0) };
  const ride = (v0: number, power: number, seconds: number, road = flat) =>
    step(v0, power, seconds, rider, road);

  it('settles on the steady speed from a standstill', () => {
    expect(ride(0, 200, 180)).toBeCloseTo(steadySpeed(200, rider, flat), 2);
  });

  it('stays still without pedalling on the flat', () => {
    expect(ride(0, 0, 10)).toBe(0);
  });

  it('coasts to a stop without rolling backwards', () => {
    expect(ride(10, 0, 600)).toBe(0);
    expect(ride(2, 0, 120, { ...flat, grade: 0.05 })).toBe(0);
  });

  it('rolls down a descent from a standstill', () => {
    const descent = { ...flat, grade: -0.06 };
    const v = ride(0, 0, 120, descent);
    expect(v).toBeGreaterThan(10);
    expect(v).toBeCloseTo(steadySpeed(0.001, rider, descent), 0);
  });

  it('does not depend on the frame rate', () => {
    let at30 = 0;
    let at144 = 0;
    for (let i = 0; i < 30 * 20; i += 1) at30 = ride(at30, 300, 1 / 30);
    for (let i = 0; i < 144 * 20; i += 1) at144 = ride(at144, 300, 1 / 144);
    expect(at30).toBeCloseTo(at144, 1);
  });
});
