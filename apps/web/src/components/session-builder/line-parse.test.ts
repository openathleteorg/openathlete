import { describe, expect, it } from 'vitest';

import {
  type CreateWorkoutStepDto,
  SPORT_TYPE,
  TRAINING_ZONE_TYPE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import { keepHiddenTargets, lineOf, parseLine } from './line-parse';
import type { BuilderEnv } from './use-builder-env';

const env = {
  sport: SPORT_TYPE.RUNNING,
  athleteId: 7,
  zones: [
    {
      trainingZoneId: 12,
      type: TRAINING_ZONE_TYPE.HEARTRATE,
      index: 1,
      name: 'Zone 2',
    },
  ],
  zoneType: TRAINING_ZONE_TYPE.HEARTRATE,
  locale: 'en',
  unitSystem: 'METRIC',
} as BuilderEnv;

const fromTemplate = (name: string): CreateWorkoutStepDto => ({
  stepType: WORKOUT_STEP_TYPE.STEADY,
  durationType: WORKOUT_DURATION_TYPE.TIME,
  durationValue: 1200,
  targets: [
    {
      targetType: WORKOUT_TARGET_TYPE.ZONE,
      targetValue: 999,
      zoneReference: { type: TRAINING_ZONE_TYPE.HEARTRATE, name },
    },
  ],
});

describe('editing a line of a template made on another athlete', () => {
  it("writes the athlete's zone of the same name", () => {
    expect(lineOf(fromTemplate('Zone 2'), env)).toBe('20m Z2');
  });

  it('keeps a zone target the athlete lacks', () => {
    const step = fromTemplate('Threshold');
    const { steps } = parseLine(
      lineOf(step, env),
      env,
      WORKOUT_STEP_TYPE.STEADY,
    );
    expect(keepHiddenTargets([step], steps, env)[0].targets).toEqual(
      step.targets,
    );
  });
});

describe('exclusive targets in the session editor', () => {
  it('rejects a zone and explicit target of the same variable', () => {
    for (const text of ['20m Z2 140bpm', '20m 140bpm Z2']) {
      expect(
        parseLine(text, env, WORKOUT_STEP_TYPE.STEADY).errors,
      ).toContainEqual(expect.objectContaining({ code: 'duplicate_target' }));
    }
  });

  it('allows a heart-rate zone and pace', () => {
    const result = parseLine('20m Z2 4:30/km', env, WORKOUT_STEP_TYPE.STEADY);
    expect(result.errors).toEqual([]);
    expect(result.steps[0].targets).toHaveLength(2);
  });

  it('does not reattach an unresolved zone when the edited text specifies its variable', () => {
    const result = parseLine('20m 140bpm', env, WORKOUT_STEP_TYPE.STEADY);
    expect(
      keepHiddenTargets([fromTemplate('Threshold')], result.steps, env)[0]
        .targets,
    ).toEqual(result.steps[0].targets);
  });
});
