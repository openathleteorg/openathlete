import { STANDARD_GRAVITY } from './air';

/**
 * Road cycling power, after Martin, Milliken, Cobb, McFadden & Coggan (1998),
 * "Validation of a mathematical model for road cycling power", Journal of
 * Applied Biomechanics 14(3), 276-291, doi:10.1123/jab.14.3.276. The model
 * predicted SRM power with R² = 0.97 and a standard error of 2.7 W.
 *
 * P_tot = [ ½ρ(CdA + Fw)·Va²·Vg            aerodynamic drag (eq. 4)
 *         + Crr·m·g·cos(atan G)·Vg         rolling resistance
 *         + Vg·(91 + 8.7·Vg)·10⁻³          wheel bearing friction
 *         + m·g·sin(atan G)·Vg             potential energy
 *         + ½(m + I/r²)·ΔVg²/Δt ] / Ec     kinetic energy
 *
 * Constants named MARTIN_* are the paper's; the others are noted where set.
 * See ./SOURCES.md.
 */

/** Drivetrain efficiency measured against the flywheel, 97.698 % */
export const MARTIN_CHAIN_EFFICIENCY = 0.97698;
/** Incremental drag area of the rotating spokes, m² (Appendix I) */
export const MARTIN_SPOKE_DRAG_AREA = 0.0044;
/** Moment of inertia of both wheels, kg·m² ("approximately 0.14") */
export const MARTIN_WHEEL_INERTIA = 0.14;
/** Wheel radius, m */
export const MARTIN_WHEEL_RADIUS = 0.311;
/**
 * Rolling resistance: the mean of the ten high-pressure clinchers on smooth
 * asphalt Kyle (1988) measured (0.0027 to 0.0040), which the paper used
 */
export const MARTIN_CRR_ASPHALT = 0.0032;

export interface RiderSetup {
  /** Rider and bike, kg */
  massKg: number;
  /** Drag area, m² */
  cda: number;
  crr: number;
  /** Defaults to MARTIN_CHAIN_EFFICIENCY */
  chainEfficiency?: number;
  /** Defaults to standard gravity; Martin's appendix uses 9.81 */
  gravity?: number;
}

export interface RoadConditions {
  /** Rise over run (0.05 for 5 %), as Martin's G_R */
  grade: number;
  /** kg/m³ */
  airDensity: number;
  /** Air speed along the direction of travel added by the wind, m/s (headwind > 0) */
  headwindMs?: number;
  /**
   * Fraction of the aerodynamic drag left by riders ahead (1: no draft).
   * Set by the drafting model; Martin's model rides alone.
   */
  dragFactor?: number;
}

/** The breakdown of the power needed at a steady ground speed, in watts */
export interface PowerTerms {
  aerodynamic: number;
  rolling: number;
  bearings: number;
  gravity: number;
  kinetic: number;
  /** At the wheel: the sum of the terms above */
  net: number;
  /** At the cranks: net / Ec */
  total: number;
}

export function effectiveMass(massKg: number): number {
  return massKg + MARTIN_WHEEL_INERTIA / MARTIN_WHEEL_RADIUS ** 2;
}

/**
 * The power the rider must put out (eq. 9 of the paper). `speedMs` is the
 * mean ground speed, `accelerationTerm` the change of ½(m + I/r²)V² over the
 * time, in watts, when the speed is not steady.
 */
export function powerTerms(
  speedMs: number,
  rider: RiderSetup,
  road: RoadConditions,
  kineticW = 0,
): PowerTerms {
  const g = rider.gravity ?? STANDARD_GRAVITY;
  const angle = Math.atan(road.grade);
  const air = speedMs + (road.headwindMs ?? 0);
  const aerodynamic =
    0.5 *
    road.airDensity *
    (rider.cda * (road.dragFactor ?? 1) + MARTIN_SPOKE_DRAG_AREA) *
    air *
    Math.abs(air) *
    speedMs;
  const rolling = speedMs * Math.cos(angle) * rider.crr * rider.massKg * g;
  const bearings = speedMs * (91 + 8.7 * speedMs) * 1e-3;
  const gravity = speedMs * rider.massKg * g * Math.sin(angle);
  const net = aerodynamic + rolling + bearings + gravity + kineticW;
  return {
    aerodynamic,
    rolling,
    bearings,
    gravity,
    kinetic: kineticW,
    net,
    total: net / (rider.chainEfficiency ?? MARTIN_CHAIN_EFFICIENCY),
  };
}

/**
 * The steady speed a power holds (the kinetic term at zero), by bisection:
 * the needed power rises with speed whenever the rider moves forward.
 * Returns 0 when the power cannot move the bike (or gravity alone would
 * roll it, which the caller's integrator handles).
 */
export function steadySpeed(
  powerW: number,
  rider: RiderSetup,
  road: RoadConditions,
): number {
  let low = 0;
  let high = 40; // m/s: 144 km/h, beyond any ridden descent
  if (powerTerms(high, rider, road).total < powerW) return high;
  for (let i = 0; i < 60; i += 1) {
    const mid = (low + high) / 2;
    if (powerTerms(mid, rider, road).total < powerW) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}
