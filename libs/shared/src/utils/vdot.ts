import type { BestRecordDto } from '../types/dtos/core/records.dto';
import { RECORD_TYPE } from '../types/misc/core/record-type.enum';

// Daniels and Gilbert's formulas hold from about 1500 m to the marathon:
// shorter efforts are anaerobic, longer ones depend on fuelling
const MIN_DISTANCE = 1500;
const MAX_DISTANCE = 42195;

/** Oxygen cost (ml/kg/min) of running at a speed in metres per minute. */
const oxygenCost = (metresPerMinute: number): number =>
  -4.6 + 0.182258 * metresPerMinute + 0.000104 * metresPerMinute ** 2;

/** The inverse of oxygenCost, as a speed in m/s. */
const speedAtOxygenCost = (cost: number): number => {
  const a = 0.000104;
  const b = 0.182258;
  const c = -4.6 - cost;
  return (-b + Math.sqrt(b ** 2 - 4 * a * c)) / (2 * a) / 60;
};

/** The share of VO2max a runner can hold for a race lasting these minutes. */
const sustainableFraction = (minutes: number): number =>
  0.8 +
  0.1894393 * Math.exp(-0.012778 * minutes) +
  0.2989558 * Math.exp(-0.1932605 * minutes);

export function vdotFromPerformance(metres: number, seconds: number): number {
  const minutes = seconds / 60;
  return oxygenCost(metres / minutes) / sustainableFraction(minutes);
}

/** The marathon speed (m/s) this VDOT predicts. */
function marathonSpeed(vdot: number): number {
  let fastest = 3600;
  let slowest = 12 * 3600;
  // A longer time always gives a lower VDOT
  for (let i = 0; i < 40; i++) {
    const seconds = (fastest + slowest) / 2;
    if (vdotFromPerformance(MAX_DISTANCE, seconds) > vdot) fastest = seconds;
    else slowest = seconds;
  }
  return MAX_DISTANCE / slowest;
}

export interface TrainingPaces {
  easy: { slowest: number; fastest: number };
  marathon: number;
  threshold: number;
  interval: number;
  repetition: number;
}

/** Daniels' training intensities, as speeds in m/s. */
export function trainingPaces(vdot: number): TrainingPaces {
  const atShare = (share: number) => speedAtOxygenCost(vdot * share);
  return {
    easy: { slowest: atShare(0.59), fastest: atShare(0.74) },
    marathon: marathonSpeed(vdot),
    threshold: atShare(0.88),
    interval: atShare(0.975),
    repetition: atShare(1.05),
  };
}

export interface VdotEffort {
  vdot: number;
  distance: number;
  seconds: number;
}

/** The effort giving the highest VDOT among those the formulas cover. */
export function bestVdotEffort(
  records: Pick<BestRecordDto, 'type' | 'distance' | 'value'>[],
): VdotEffort | null {
  let best: VdotEffort | null = null;
  for (const { type, distance, value } of records) {
    if (type !== RECORD_TYPE.SPEED || distance === null) continue;
    if (distance < MIN_DISTANCE || distance > MAX_DISTANCE) continue;
    const vdot = vdotFromPerformance(distance, value);
    if (!best || vdot > best.vdot) best = { vdot, distance, seconds: value };
  }
  return best;
}
