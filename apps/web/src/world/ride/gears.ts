/**
 * Virtual gears, as Zwift's and Wahoo's virtual shifting: the rider shifts
 * on the screen or the keyboard, and the trainer resists as if the bike's
 * gear had changed. At the same cadence a bigger gear turns the wheel
 * faster: the road pushes back harder, the legs put out more watts, and
 * the world's speed (from the watts, see the physics) goes up.
 *
 * A smart trainer in simulation knows only its own flywheel's speed, the
 * grade, the rolling resistance and the air's. A gear `s` times the neutral
 * one asks the legs for the force at `s` times the speed, through `s`
 * times the travel: F′(v) = s·F(s·v), with
 * F(v) = m·g·(grade + Crr) + K·v². So the trainer is told a grade of
 * s·(grade + Crr) − Crr and an air factor of s³·K: the same resistance
 * curve a real gear gives.
 */

/** Gears on offer, like Zwift's virtual shifting */
export const GEAR_COUNT = 24;
/** The gear a ride starts in: the trainer's own feel */
export const NEUTRAL_GEAR = 12;
/** Each gear this much bigger than the one below: a road cassette's step */
const STEP = 1.065;

/** Gear `gear` (1 to GEAR_COUNT) against the neutral one */
export function gearRatio(gear: number): number {
  return STEP ** (clampGear(gear) - NEUTRAL_GEAR);
}

export const clampGear = (gear: number) =>
  Math.min(GEAR_COUNT, Math.max(1, Math.round(gear)));

export interface SimulationParameters {
  windSpeedMs: number;
  gradePercent: number;
  crr: number;
  windResistanceKgM: number;
}

/** What the trainer is told in a gear (see above); grades held to ±25 % */
export function geared(
  sim: SimulationParameters,
  gear: number,
): SimulationParameters {
  const s = gearRatio(gear);
  if (s === 1) return sim;
  // The angle whose sin θ′ + Crr·cos θ′ is s times the road's: exact, not
  // the small-angle s·(grade + Crr) − Crr
  const angle = Math.atan(sim.gradePercent / 100);
  const want = s * (Math.sin(angle) + sim.crr * Math.cos(angle));
  const norm = Math.hypot(1, sim.crr);
  const shifted = Math.tan(
    Math.asin(Math.max(-1, Math.min(1, want / norm))) - Math.atan(sim.crr),
  );
  return {
    ...sim,
    // FTMS takes the grade to 0.01 %
    gradePercent:
      Math.round(Math.max(-0.25, Math.min(0.25, shifted)) * 10000) / 100,
    windResistanceKgM: sim.windResistanceKgM * s ** 3,
  };
}

/**
 * The force at the pedals' travel for a flywheel speed, N: what a trainer
 * applies in simulation, for the virtual trainer and the tests
 */
export function simulatedForce(
  sim: SimulationParameters,
  speedMs: number,
  massKg = 80,
): number {
  const grade = sim.gradePercent / 100;
  const angle = Math.atan(grade);
  const air = speedMs + sim.windSpeedMs;
  return (
    massKg * 9.81 * (Math.sin(angle) + sim.crr * Math.cos(angle)) +
    sim.windResistanceKgM * air * Math.abs(air)
  );
}
