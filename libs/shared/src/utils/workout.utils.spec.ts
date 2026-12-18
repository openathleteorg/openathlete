import { describe, expect, it } from 'vitest';

import {
  METRIC_TYPE,
  SPORT_TYPE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_TARGET_TYPE,
} from '../types';
import {
  defaultSpeedForSport,
  estimateStepDurationFromDistance,
} from './workout.utils';

describe('estimateStepDurationFromDistance', () => {
  it('ignores a pace that is a share of a power metric', () => {
    const step = {
      stepType: 'STEADY',
      durationType: WORKOUT_DURATION_TYPE.DISTANCE,
      durationValue: 1000,
      targets: [
        {
          targetType: WORKOUT_TARGET_TYPE.PACE,
          targetValue: 0.9,
          metricType: METRIC_TYPE.CRITICAL_POWER_RUNNING,
        },
      ],
    };

    expect(
      estimateStepDurationFromDistance(
        step,
        { [METRIC_TYPE.CRITICAL_POWER_RUNNING]: 300 },
        SPORT_TYPE.RUNNING,
      ),
    ).toBeCloseTo(1000 / defaultSpeedForSport(SPORT_TYPE.RUNNING));
  });

  it.each([METRIC_TYPE.VMA, METRIC_TYPE.PACE_THRESHOLD])(
    'runs a distance at a share of %s',
    (metricType) => {
      const step = {
        stepType: 'STEADY',
        durationType: WORKOUT_DURATION_TYPE.DISTANCE,
        durationValue: 1000,
        targets: [
          { targetType: WORKOUT_TARGET_TYPE.PACE, targetValue: 1, metricType },
        ],
      };

      // 100% of 18 km/h is 5 m/s
      expect(
        estimateStepDurationFromDistance(
          step,
          { [metricType]: 18 },
          SPORT_TYPE.RUNNING,
        ),
      ).toBeCloseTo(200);
    },
  );
});
