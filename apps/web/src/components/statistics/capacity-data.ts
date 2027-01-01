import { getLocale } from '@/paraglide/runtime';
import type { Units } from '@/utils/units';

import {
  SPORT_CONFIG,
  SPORT_TYPE,
  formatSpeed,
  formatSpeedUnit,
  profileProgress,
} from '@openathlete/shared';

export {
  climbAt,
  descentAt,
  longDrift,
  referenceOutput,
  strongestChanges,
  type ProfileAxis,
  type ProfileFigure,
} from '@openathlete/shared';

/** An output of the cardiac cost, in the sport's own unit: pace for a runner */
export function formatOutput(
  bin: number,
  power: boolean,
  sport: SPORT_TYPE,
  units: Units,
): string {
  if (power) return `${bin} W`;
  const unit = units.speedUnit(SPORT_CONFIG[sport].speedUnit);
  return `${formatSpeed(bin / 3.6, unit, getLocale())} ${formatSpeedUnit(unit)}`;
}

/** Change in percent, signed so that positive is progress */
export const progress = profileProgress;
