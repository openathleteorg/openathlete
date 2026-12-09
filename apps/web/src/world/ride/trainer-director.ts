import type { TrainerControl } from '../devices/drivers';
import { airDensity } from '../physics/air';
import type { RiderSetup } from '../physics/cycling-model';
import { NEUTRAL_GEAR, geared } from './gears';

/**
 * Default share of the road's grade the trainer is asked to feel, as the
 * "trainer difficulty" of other apps: the speed always comes from the full
 * grade, only the resistance at the pedals is softened.
 */
export const TRAINER_DIFFICULTY = 0.5;
/** s between two SIM updates: the control point takes one command at a time */
export const SIM_INTERVAL_S = 1;
/**
 * s between two ERG targets while a ramp moves it; a new interval or a
 * change the rider asked for goes out at once
 */
export const ERG_INTERVAL_S = 1;

export interface DirectorInput {
  dtS: number;
  /** ERG watts, or null to ride the road */
  targetW: number | null;
  /** Changes when the session moves to another interval */
  intervalIndex: number;
  /** The rider changed the session: send now */
  urgent: boolean;
  grade: number;
  elevationM: number;
  /** The virtual gear (see gears.ts); a shift goes out at once */
  gear?: number;
}

/**
 * Decides what the trainer hears: an ERG target while the session holds a
 * power and the trainer can hold it, the road (SIM) otherwise, each only
 * when it changed and no faster than the control point can take.
 */
export class TrainerDirector {
  private sinceSim = SIM_INTERVAL_S;
  private sinceErg = ERG_INTERVAL_S;
  private sentGrade: number | null = null;
  private sentGear = NEUTRAL_GEAR;
  private sentTarget: number | null = null;
  private sentIndex = -1;

  constructor(
    private readonly rider: RiderSetup,
    /** Read at each update: the rider may change it mid-ride */
    private readonly difficulty: () => number = () => TRAINER_DIFFICULTY,
  ) {}

  update(control: TrainerControl | null, input: DirectorInput) {
    this.sinceSim += input.dtS;
    this.sinceErg += input.dtS;
    if (!control) return;
    if (control.erg && input.targetW !== null) {
      const due =
        this.sinceErg >= ERG_INTERVAL_S ||
        input.intervalIndex !== this.sentIndex ||
        input.urgent;
      if (input.targetW !== this.sentTarget && due) {
        control.setTargetPower(input.targetW);
        this.sentTarget = input.targetW;
        this.sentIndex = input.intervalIndex;
        this.sinceErg = 0;
        // Back to SIM later: the road goes out again then
        this.sentGrade = null;
      }
      return;
    }
    const gear = input.gear ?? NEUTRAL_GEAR;
    const shifted = gear !== this.sentGear;
    if (!control.simulation || (this.sinceSim < SIM_INTERVAL_S && !shifted))
      return;
    this.sinceSim = 0;
    this.sentTarget = null;
    const grade = Math.round(input.grade * this.difficulty() * 1000) / 10;
    if (grade === this.sentGrade && !shifted) return;
    this.sentGrade = grade;
    this.sentGear = gear;
    control.setSimulation(
      geared(
        {
          windSpeedMs: 0,
          gradePercent: grade,
          crr: this.rider.crr,
          // ½ρCdA, the factor of V² in the drag force (FTMS 4.16.2.18)
          windResistanceKgM:
            0.5 * airDensity(input.elevationM) * this.rider.cda,
          massKg: this.rider.massKg,
        },
        gear,
      ),
    );
  }
}
