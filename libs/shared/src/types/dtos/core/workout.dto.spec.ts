import { describe, expect, it } from 'vitest';

import { knownMetricType } from '../../../utils/workout.utils';
import { METRIC_TYPE, WORKOUT_TARGET_TYPE } from '../../misc';
import { createWorkoutStepTargetSchema } from './workout.dto';

describe('createWorkoutStepTargetSchema', () => {
  // An AI model answered a zone target with the metric "HEARTRATE", which is
  // a target type: the database refused the session with a 500
  it('refuses a metric the database does not know', () => {
    const parsed = createWorkoutStepTargetSchema.safeParse({
      targetType: WORKOUT_TARGET_TYPE.ZONE,
      targetValue: 117080,
      metricType: 'HEARTRATE',
    });

    expect(parsed.success).toBe(false);
  });

  it('accepts a known metric, and none', () => {
    for (const metricType of [METRIC_TYPE.HR_MAX, null, undefined]) {
      const parsed = createWorkoutStepTargetSchema.safeParse({
        targetType: WORKOUT_TARGET_TYPE.HEARTRATE,
        targetValue: 0.85,
        metricType,
      });

      expect(parsed.success).toBe(true);
    }
  });
});

describe('knownMetricType', () => {
  it('keeps a metric and drops any other name', () => {
    expect(knownMetricType('VMA')).toBe(METRIC_TYPE.VMA);
    expect(knownMetricType('HEARTRATE')).toBeNull();
    expect(knownMetricType('')).toBeNull();
    expect(knownMetricType(null)).toBeNull();
    expect(knownMetricType(undefined)).toBeNull();
  });
});
