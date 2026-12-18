import { describe, expect, it } from 'vitest';

import {
  EVENT_TYPE,
  EventTemplate,
  METRIC_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import { templateNeedsEdit } from './template-needs-edit';

type Target = {
  targetType: WORKOUT_TARGET_TYPE;
  targetMin?: number | null;
  targetMax?: number | null;
  metricType?: METRIC_TYPE | null;
};

function template(type: EVENT_TYPE, targets: Target[]): EventTemplate {
  return {
    event: {
      type,
      workout: {
        steps: [{ repeatBlock: { childSteps: [{ targets }] } }],
      },
    },
  } as unknown as EventTemplate;
}

const percentPower: Target = {
  targetType: WORKOUT_TARGET_TYPE.POWER,
  targetMin: 0.8,
  targetMax: 0.9,
};

describe('templateNeedsEdit', () => {
  it('flags a training template with a percentage target and no metric', () => {
    expect(
      templateNeedsEdit(template(EVENT_TYPE.TRAINING, [percentPower])),
    ).toBe(true);
  });

  it('accepts a percentage target that names its metric', () => {
    expect(
      templateNeedsEdit(
        template(EVENT_TYPE.TRAINING, [
          { ...percentPower, metricType: METRIC_TYPE.FTP_CYCLING },
        ]),
      ),
    ).toBe(false);
  });

  it('accepts absolute values', () => {
    expect(
      templateNeedsEdit(
        template(EVENT_TYPE.TRAINING, [
          { ...percentPower, targetMin: 220, targetMax: 250 },
        ]),
      ),
    ).toBe(false);
  });

  it('accepts a slow absolute pace, which reads like a fraction', () => {
    expect(
      templateNeedsEdit(
        template(EVENT_TYPE.TRAINING, [
          {
            targetType: WORKOUT_TARGET_TYPE.PACE,
            targetMin: 1.5,
            targetMax: 1.8,
          },
        ]),
      ),
    ).toBe(false);
  });

  it('ignores templates that are not trainings or have no workout', () => {
    expect(templateNeedsEdit(template(EVENT_TYPE.NOTE, [percentPower]))).toBe(
      false,
    );
    expect(templateNeedsEdit({} as EventTemplate)).toBe(false);
  });
});
