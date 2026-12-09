import { airDensity } from '../physics/air';
import { MARTIN_CRR_ASPHALT, type RiderSetup } from '../physics/cycling-model';
import { step } from '../physics/integrator';
import { type Route, elevationAt, gradeAt, wrapDistance } from '../route/route';

/** Assumptions, listed in physics/SOURCES.md */
export const DEFAULT_CDA = 0.32;
export const DEFAULT_BIKE_MASS_KG = 8;
export const DEFAULT_RIDER_MASS_KG = 75;

export interface RideState {
  /** s of riding, pauses left out */
  elapsedS: number;
  /** m covered, not folded into the route */
  distanceM: number;
  speedMs: number;
  /** Rise over run under the rider */
  grade: number;
  elevationM: number;
  /** m climbed */
  ascentM: number;
  /** J at the cranks */
  workJ: number;
}

export const initialRide = (): RideState => ({
  elapsedS: 0,
  distanceM: 0,
  speedMs: 0,
  grade: 0,
  elevationM: 0,
  ascentM: 0,
  workJ: 0,
});

export function riderSetup(
  riderMassKg: number | null,
  bikeMassKg = DEFAULT_BIKE_MASS_KG,
): RiderSetup {
  return {
    massKg: (riderMassKg ?? DEFAULT_RIDER_MASS_KG) + bikeMassKg,
    cda: DEFAULT_CDA,
    crr: MARTIN_CRR_ASPHALT,
  };
}

/**
 * Advances the ride by `dtS` at a power: the speed comes from the physics,
 * never from the trainer, so every trainer gives the same speed for the
 * same watts.
 */
export function advanceRide(
  state: RideState,
  route: Route,
  rider: RiderSetup,
  powerW: number,
  dtS: number,
  /** The drag left by riders ahead (see traffic.ts): 1 riding alone */
  dragFactor = 1,
): RideState {
  const at = wrapDistance(route, state.distanceM);
  const grade = gradeAt(route, at);
  const elevation = elevationAt(route, at);
  const speed = step(state.speedMs, powerW, dtS, rider, {
    grade,
    airDensity: airDensity(elevation),
    dragFactor,
  });
  const distance = state.distanceM + ((state.speedMs + speed) / 2) * dtS;
  const nextElevation = elevationAt(route, wrapDistance(route, distance));
  return {
    elapsedS: state.elapsedS + dtS,
    distanceM: distance,
    speedMs: speed,
    grade,
    elevationM: nextElevation,
    ascentM: state.ascentM + Math.max(0, nextElevation - elevation),
    workJ: state.workJ + Math.max(0, powerW) * dtS,
  };
}
