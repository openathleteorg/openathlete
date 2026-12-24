import type { BikeModel, Posture, RiderModel } from '../rider/spec';

/** The least time spent in a posture before changing, s */
const HOLD_S = 2.5;
const RPM = (Math.PI * 2) / 60;

/**
 * How a rider sits for the situation, as a real one would:
 * - steep climbs (over 8 %) at a grinding cadence: out of the saddle;
 * - steady climbs (over 4 %): sitting up, hands on the tops;
 * - descending fast, or freewheeling down: tucked low on the drops;
 * - flat out on the flat (high cadence, fast): sprinting on the drops;
 * - fast on the flat: on the drops, aero;
 * - otherwise: on the hoods.
 * Each threshold is a little lower to stay in a posture than to enter it
 */
export function postureFor(
  cadenceRpm: number,
  speedMs: number,
  grade: number,
  current: Posture,
): Posture {
  const kmh = speedMs * 3.6;
  const stay = (posture: Posture, enter: number, keep: number) =>
    current === posture ? keep : enter;
  if (kmh < 2) return 'hoods';
  if (grade > stay('climb', 0.08, 0.065) && cadenceRpm > 0 && cadenceRpm < 82)
    return 'climb';
  if (grade > stay('tops', 0.04, 0.03) && cadenceRpm > 0) return 'tops';
  if (
    grade < -stay('aero', 0.03, 0.02) &&
    (cadenceRpm < 20 || kmh > stay('aero', 45, 40))
  )
    return 'aero';
  if (
    cadenceRpm > stay('sprint', 108, 100) &&
    kmh > stay('sprint', 42, 38) &&
    Math.abs(grade) < 0.03
  )
    return 'sprint';
  if (kmh > stay('aero', 38, 34) && grade < 0.02) return 'aero';
  return 'hoods';
}

/**
 * The legs' part of a ride, from what the sensors say: a figure or two a
 * second, made into cranks that turn as legs turn them. For the player and
 * the riders around alike.
 */
export class Pedalling {
  posture: Posture = 'hoods';
  /** Seconds in the current posture */
  private held = 0;
  /** What the cranks turn at, following the cadence, rad/s */
  private rate = 0;
  private effort = 0.15;
  private wheel = 0;
  /** Freewheeling: the angle the cranks come to rest at, level */
  private rest: number | null = null;

  constructor(private crank = 0) {}

  /** A frame: the rider and their bike moved to where they are now */
  ride(
    rider: RiderModel,
    bike: BikeModel,
    dtS: number,
    cadenceRpm: number,
    speedMs: number,
    grade: number,
  ) {
    // The posture the situation calls for, held a while before another
    // one is taken: no flicking between two at a threshold
    this.held += dtS;
    const next = postureFor(cadenceRpm, speedMs, grade, this.posture);
    if (next !== this.posture && this.held > HOLD_S) {
      this.posture = next;
      this.held = 0;
      rider.setPosture(next);
    }
    this.turn(dtS, cadenceRpm);
    this.wheel += (speedMs / bike.fit.wheelRadius) * dtS;
    // As hard as the speed and the slope ask of a rider, freewheeling aside
    const watts = 765 * (grade + 0.005) * speedMs + 0.2 * speedMs ** 3;
    const effort =
      cadenceRpm < 15 ? 0.1 : Math.min(1, Math.max(0.15, watts / 550));
    this.effort += (effort - this.effort) * (1 - Math.exp(-dtS / 0.8));
    rider.pose(this.crank, dtS, this.effort);
    bike.setCrank(this.crank, rider.pedalPitch(this.crank));
    bike.setWheels(this.wheel);
    bike.object.rotation.x = rider.object.rotation.x;
  }

  private turn(dtS: number, cadenceRpm: number) {
    this.rate += (cadenceRpm * RPM - this.rate) * (1 - Math.exp(-dtS / 0.35));
    let rate = this.rate;
    if (cadenceRpm < 5 && rate < 3.5) {
      // Freewheeling, the pedals are left level, a foot forward
      this.rest ??= Math.ceil((this.crank - 1e-3) / Math.PI) * Math.PI;
      const left = this.rest - this.crank;
      rate = Math.min(Math.max(rate, 2.5), left * 5);
    } else {
      this.rest = null;
      // Quicker through each push than over the top, the more so the
      // harder and the slower: a climb is ridden in thrusts
      const thrust = Math.min(0.16, (0.9 * this.effort) / Math.max(3, rate));
      rate *= 1 + thrust * Math.cos(2 * (this.crank - 0.35));
    }
    this.crank += rate * dtS;
  }

  /** Goes on from another's: the cranks, the wheels and the posture */
  takeOver(from: Pedalling) {
    Object.assign(this, from);
  }
}
