import { describe, expect, it } from 'vitest';

import { knownMetricType } from '../../../utils/workout.utils';
import {
  METRIC_TYPE,
  TRAINING_ZONE_TYPE,
  WORKOUT_TARGET_TYPE,
} from '../../misc';
import {
  createWorkoutStepDtoSchema,
  createWorkoutStepTargetSchema,
  zoneReferenceSchema,
} from './workout.dto';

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

describe('createWorkoutStepDtoSchema', () => {
  it('takes a known stroke, none, and refuses another', () => {
    const accepts = (swimStroke: unknown) =>
      createWorkoutStepDtoSchema.safeParse({
        orderIndex: 0,
        stepType: 'STEADY',
        durationType: 'DISTANCE',
        durationValue: 100,
        targets: [],
        swimStroke,
      }).success;

    expect(accepts('BUTTERFLY')).toBe(true);
    expect(accepts(null)).toBe(true);
    expect(accepts(undefined)).toBe(true);
    expect(accepts('DOGGY')).toBe(false);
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

describe('zoneReferenceSchema', () => {
  it('accepts a zone type and a name', () => {
    const parsed = createWorkoutStepTargetSchema.safeParse({
      targetType: WORKOUT_TARGET_TYPE.ZONE,
      targetValue: 12,
      zoneReference: { type: TRAINING_ZONE_TYPE.HEARTRATE, name: 'Endurance' },
    });

    expect(parsed.success).toBe(true);
  });

  it('refuses an unknown zone type or an empty name', () => {
    for (const reference of [
      { type: 'CADENCE', name: 'Endurance' },
      { type: TRAINING_ZONE_TYPE.POWER, name: '  ' },
      { type: TRAINING_ZONE_TYPE.POWER },
    ]) {
      expect(zoneReferenceSchema.safeParse(reference).success).toBe(false);
    }
  });
});
