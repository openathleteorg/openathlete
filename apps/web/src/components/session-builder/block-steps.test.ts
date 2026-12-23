import { describe, expect, it } from 'vitest';

import {
  type CreateWorkoutStepDto,
  TRAINING_ZONE_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import { blockStepsFor } from './block-steps';
import type { BuilderEnv } from './use-builder-env';

const env = {
  zonesByType: {
    [TRAINING_ZONE_TYPE.PACE]: [{ id: 42, index: 3, name: 'Threshold' }],
  },
} as unknown as BuilderEnv;

const effort = (name: string): CreateWorkoutStepDto => ({
  stepType: WORKOUT_STEP_TYPE.INTERVAL_ACTIVE,
  notes: 'Stay tall',
  targets: [
    {
      targetType: WORKOUT_TARGET_TYPE.ZONE,
      targetValue: 999,
      zoneReference: { type: TRAINING_ZONE_TYPE.PACE, name },
    },
  ],
});

describe('blockStepsFor', () => {
  it("finds the athlete's zones by name, inside repeats too", () => {
    const [repeat, single] = blockStepsFor(
      [
        {
          stepType: WORKOUT_STEP_TYPE.REPEAT,
          repeatBlock: { repetitions: 6, childSteps: [effort('threshold')] },
        },
        effort('Threshold'),
      ],
      env,
    );
    const child = repeat.repeatBlock?.childSteps[0];
    expect(child?.targets?.[0].targetValue).toBe(42);
    expect(child?.notes).toBe('Stay tall');
    expect(repeat.repeatBlock?.repetitions).toBe(6);
    expect(single.targets?.[0].targetValue).toBe(42);
  });

  it('keeps the target of a zone the athlete lacks', () => {
    const step = effort('Sprint');
    expect(blockStepsFor([step], env)[0].targets).toEqual(step.targets);
  });
});
