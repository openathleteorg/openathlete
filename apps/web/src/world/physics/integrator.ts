import { STANDARD_GRAVITY } from './air';
import {
  MARTIN_CHAIN_EFFICIENCY,
  MARTIN_SPOKE_DRAG_AREA,
  type RiderSetup,
  type RoadConditions,
  effectiveMass,
} from './cycling-model';

/**
 * Moves the rider through time with Martin's model written as forces:
 * (m + I/r²)·dV/dt = Ec·P/V − (the resistive forces of eq. 9).
 *
 * The paper validates the power balance at riding speeds. Two numerical
 * choices of ours keep it defined at a standstill, documented in SOURCES.md:
 * - the propulsive force is Ec·P/max(V, V_MIN): it cannot grow without
 *   bound as V → 0 (a rider's force at the pedals is finite);
 * - rolling resistance and bearing friction only hold a stopped bike still,
 *   they never push it backwards; the bike does not roll backwards.
 */
export const V_MIN_PROPULSION = 1; // m/s
/** Longest step integrated at once, s: semi-implicit Euler stays accurate */
const MAX_STEP_S = 0.05;

export function step(
  speedMs: number,
  powerW: number,
  dtS: number,
  rider: RiderSetup,
  road: RoadConditions,
): number {
  let v = speedMs;
  let remaining = dtS;
  while (remaining > 1e-9) {
    const dt = Math.min(MAX_STEP_S, remaining);
    remaining -= dt;
    v = advance(v, powerW, dt, rider, road);
  }
  return v;
}

function advance(
  v: number,
  powerW: number,
  dt: number,
  rider: RiderSetup,
  road: RoadConditions,
): number {
  const g = rider.gravity ?? STANDARD_GRAVITY;
  const angle = Math.atan(road.grade);
  const air = v + (road.headwindMs ?? 0);
  const drag =
    0.5 *
    road.airDensity *
    (rider.cda * (road.dragFactor ?? 1) + MARTIN_SPOKE_DRAG_AREA) *
    air *
    Math.abs(air);
  const gravity = rider.massKg * g * Math.sin(angle);
  const rolling = rider.crr * rider.massKg * g * Math.cos(angle);
  // Martin's bearing power V(91 + 8.7V)·10⁻³ W, as a force
  const bearings = (91 + 8.7 * v) * 1e-3;
  const propulsion =
    (Math.max(0, powerW) * (rider.chainEfficiency ?? MARTIN_CHAIN_EFFICIENCY)) /
    Math.max(v, V_MIN_PROPULSION);

  const driving = propulsion - drag - gravity;
  const friction = rolling + bearings;
  if (v <= 1e-6 && driving <= friction) return 0;
  const next = v + ((driving - friction) / effectiveMass(rider.massKg)) * dt;
  return Math.max(0, next);
}
