import type { CreateWorkoutStepDto } from '@openathlete/shared';
import { zoneForTarget } from '@openathlete/shared';

import { zoneCandidates } from '../workout/workout-profile';
import type { BuilderEnv } from './use-builder-env';

/**
 * A saved block's steps for the session's athlete. A block keeps the zone
 * ids of the athlete it was built for; the zone's name finds this athlete's.
 * A zone they lack keeps its name, as in a session made from a template.
 */
export function blockStepsFor(
  steps: CreateWorkoutStepDto[],
  env: Pick<BuilderEnv, 'zonesByType'>,
): CreateWorkoutStepDto[] {
  const zones = zoneCandidates(env.zonesByType);
  const adapt = (step: CreateWorkoutStepDto): CreateWorkoutStepDto => ({
    ...step,
    targets: step.targets?.map((target) => {
      const zone = zoneForTarget(target, zones);
      return zone ? { ...target, targetValue: zone.trainingZoneId } : target;
    }),
    repeatBlock: step.repeatBlock && {
      ...step.repeatBlock,
      childSteps: step.repeatBlock.childSteps.map(adapt),
    },
  });
  return steps.map(adapt);
}
