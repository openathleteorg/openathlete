import { airDensity } from '../physics/air';
import { type RiderSetup, steadySpeed } from '../physics/cycling-model';
import { type Route, elevationAt, gradeAt } from '../route/route';
import type { ErgInterval, ErgPlan } from './erg-plan';
import type { ErgSessionState } from './erg-session';

/** A change of step ahead: where on the route the rider should reach it */
export interface Gate {
  /** The interval starting there */
  index: number;
  interval: ErgInterval;
  /** m along the route (not folded onto a lap) */
  distanceM: number;
}

/** Gates are projected this far ahead at most, m */
export const GATES_AHEAD = 1500;
/** And this many at most */
const MOST = 8;
/** The projection's time step, s */
const STEP_S = 2;
/** How fast the projected speed settles to a step's own, s */
const SETTLE_S = 8;

/** The power a step asks for at its middle, the rider's bias applied */
function stepPower(interval: ErgInterval, bias: number): number | null {
  if (interval.target.kind !== 'power') return null;
  return ((interval.target.startW + interval.target.endW) / 2) * (1 + bias);
}

/**
 * Where the coming changes of step fall on the route: the rest of the step
 * under way, then each next one, ridden ahead in thought. A timed step
 * lasts its time at the speed its power gives on the road there (the
 * physics' own steady speed, settling from the rider's speed now); a step
 * by distance lasts its distance; a step with no end the rider can be
 * told of (a lap button) stops the projection. Free steps keep the
 * rider's speed now. Recomputed as the ride goes: the gates move a little
 * as the rider rides faster or slower than planned, and reach the rider
 * exactly when the step changes.
 */
export function projectGates(
  plan: ErgPlan,
  state: ErgSessionState,
  route: Route,
  rider: RiderSetup,
  distanceM: number,
  speedMs: number,
): Gate[] {
  const gates: Gate[] = [];
  if (state.finished) return gates;
  let at = distanceM;
  let speed = Math.max(speedMs, 1);
  const free = Math.max(speedMs, 4);
  for (
    let index = state.index;
    index < plan.intervals.length && gates.length < MOST;
    index += 1
  ) {
    const interval = plan.intervals[index];
    const end = interval.end;
    const current = index === state.index;
    if (end.type === 'manual') break;
    if (end.type === 'distance') {
      at += end.meters - (current ? state.intervalDistanceM : 0);
    } else {
      let left = end.seconds - (current ? state.intervalElapsedS : 0);
      const power = stepPower(interval, state.bias);
      while (left > 1e-6 && at - distanceM < GATES_AHEAD) {
        const dt = Math.min(STEP_S, left);
        const want =
          power === null
            ? free
            : steadySpeed(power, rider, {
                grade: gradeAt(route, at),
                airDensity: airDensity(elevationAt(route, at)),
              });
        speed += (want - speed) * (1 - Math.exp(-dt / SETTLE_S));
        at += speed * dt;
        left -= dt;
      }
      if (left > 1e-6) break;
    }
    if (at - distanceM > GATES_AHEAD) break;
    const next = plan.intervals[index + 1];
    if (!next) break;
    gates.push({ index: index + 1, interval: next, distanceM: at });
  }
  return gates;
}
