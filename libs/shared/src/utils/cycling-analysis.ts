import { SPORT_TYPE } from '../types/misc/core/sport-type.enum';

const pedalCycling = [
  SPORT_TYPE.CYCLING,
  SPORT_TYPE.GRAVEL_RIDE,
  SPORT_TYPE.MOUNTAIN_BIKE_RIDE,
  SPORT_TYPE.VIRTUAL_RIDE,
] as const;

/**
 * Eligibility belongs to each calculation, not to the general cycling group.
 * The current models support the same four modalities; keeping separate
 * entries lets a future model expand without silently changing the others.
 * Each calculation also checks the recorded signals it needs. Assisted-power
 * provenance and adaptive cycling models remain outside this initial scope.
 */
export const CYCLING_ANALYSIS_SPORTS = {
  profile: pedalCycling,
  intensity: pedalCycling,
  criticalPower: pedalCycling,
  modeledFtp: pedalCycling,
  wbal: pedalCycling,
  torque: pedalCycling,
} as const;

export type CyclingAnalysis = keyof typeof CYCLING_ANALYSIS_SPORTS;

export function supportsCyclingAnalysis(
  sport: string,
  calculation: CyclingAnalysis,
): boolean {
  return CYCLING_ANALYSIS_SPORTS[calculation].some((value) => value === sport);
}
