import type { CreateWorkoutStepDto, UnitSystem } from '@openathlete/shared';
import {
  SPORT_TYPE,
  TRAINING_ZONE_TYPE,
  getSportConfig,
} from '@openathlete/shared';

import { formatStepLength } from './step-summary';
import type { BuilderEnv } from './use-builder-env';

/** What a piece of text adds, in a few words: "6 × (1 km · 2')" */
export function describeSteps(
  steps: CreateWorkoutStepDto[],
  unitSystem: UnitSystem = 'METRIC',
): string {
  return steps
    .map((step) => {
      if (step.repeatBlock) {
        const inner = step.repeatBlock.childSteps
          .map((child) => formatStepLength(child, unitSystem) ?? '…')
          .join(' · ');
        return `${step.repeatBlock.repetitions} × (${inner})`;
      }
      return formatStepLength(step, unitSystem) ?? '…';
    })
    .join('  +  ');
}

const RUNNING = new Set<SPORT_TYPE>([
  SPORT_TYPE.RUNNING,
  SPORT_TYPE.TRAIL_RUNNING,
  SPORT_TYPE.VIRTUAL_RUN,
]);

/** Which pace the sport is coached in, if it is coached in pace at all */
export function paceUnitOf(
  sport: SPORT_TYPE,
): 'min/km' | 'min/100m' | 'min/500m' | null {
  const unit = getSportConfig(sport)?.speedUnit;
  return unit === 'min/km' || unit === 'min/100m' || unit === 'min/500m'
    ? unit
    : null;
}

/**
 * Paces as the text reads them, in the user's units: what the pace field
 * suggests. Empty for a sport coached in speed or power.
 */
export function paceExamples(
  env: Pick<BuilderEnv, 'sport' | 'unitSystem' | 'zonesByType'>,
): string[] {
  const imperial = env.unitSystem === 'IMPERIAL';
  const zone =
    env.zonesByType[TRAINING_ZONE_TYPE.PACE].length > 3 ? ['Z4 Pace'] : [];
  switch (paceUnitOf(env.sport)) {
    case 'min/km':
      return [
        ...(imperial
          ? ['7:15/mi', '7:00-7:15/mi']
          : ['4:30/km', '4:20-4:30/km']),
        // Runners are the ones who know their VMA
        ...(RUNNING.has(env.sport) ? ['95% VMA'] : []),
        ...zone,
      ];
    case 'min/100m':
      return [
        ...(imperial
          ? ['1:35/100y', '1:30-1:35/100y']
          : ['1:45/100m', '1:40-1:45/100m']),
        ...zone,
      ];
    case 'min/500m':
      return ['2:00/500m', '1:55-2:00/500m', ...zone];
    default:
      return [];
  }
}

/**
 * Typed shorthands that show what the text can do, by sport. The second is
 * the field's placeholder: a pace where the sport is coached in pace, so
 * that those who never open the help see the text reads paces too.
 */
export function quickExamples(env: BuilderEnv): string[] {
  const imperial = env.unitSystem === 'IMPERIAL';
  switch (env.sport) {
    case 'CYCLING':
    case 'VIRTUAL_RIDE':
    case 'GRAVEL_RIDE':
      return [
        "15' Z2",
        "3x(10' 95% / 5' Z1)",
        '8x(30" 120% / 30" Z1)',
        "10' Z1",
      ];
    case 'SWIMMING':
      return imperial
        ? [
            '400yd Z1',
            '8x(100yd 1:35/100y / 20s)',
            '4x(50yd Z5 / 30s)',
            '200yd Z1',
          ]
        : [
            '400m Z1',
            '8x(100m 1:45/100m / 20s)',
            '4x(50m Z5 / 30s)',
            '200m Z1',
          ];
    default:
      return [
        "15' Z2",
        paceUnitOf(env.sport) === 'min/km'
          ? imperial
            ? "6x(1mi 6:10/mi / 2' Z1)"
            : "6x(1km 3:50/km / 2' Z1)"
          : imperial
            ? "6x(1mi Z4 / 2' Z1)"
            : "6x(1km Z4 / 2' Z1)",
        '10x30/30 Z5',
        "3x(10' Z3) r2'",
        "10' Z1",
      ];
  }
}
