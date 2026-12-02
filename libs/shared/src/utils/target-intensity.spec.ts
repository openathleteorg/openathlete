import { describe, expect, it } from 'vitest';

import {
  TRAINING_ZONE_TYPE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
} from '../types/misc';
import { METRIC_TYPE } from '../types/misc/core/metric-type.enum';
import { SPORT_TYPE } from '../types/misc/core/sport-type.enum';
import { getTargetIntensity } from './target-intensity';
import {
  estimateStepDistanceFromDuration,
  estimateStepDurationFromDistance,
} from './workout.utils';

describe('getTargetIntensity', () => {
  it('reads a share of threshold heart rate in bpm', () => {
    const target = {
      targetType: WORKOUT_TARGET_TYPE.HEARTRATE,
      targetMin: 0.9,
      targetMax: 1,
      metricType: METRIC_TYPE.HR_THRESHOLD,
    };
    expect(
      getTargetIntensity(target, { [METRIC_TYPE.HR_THRESHOLD]: 160 }),
    ).toEqual({ value: null, min: 144, max: 160 });
    // Without the athlete's value, the default of 170 bpm
    expect(getTargetIntensity(target, undefined)).toEqual({
      value: null,
      min: 153,
      max: 170,
    });
  });

  it('reads a share of threshold pace as a speed in m/s, from km/h', () => {
    const target = {
      targetType: WORKOUT_TARGET_TYPE.PACE,
      targetValue: 1,
      metricType: METRIC_TYPE.PACE_THRESHOLD,
    };
    expect(
      getTargetIntensity(target, {
        [METRIC_TYPE.PACE_THRESHOLD]: { value: 14.4 },
      }).value,
    ).toBeCloseTo(4);
    expect(getTargetIntensity(target, {}).value).toBeCloseTo(12.5 / 3.6);
  });

  it('keeps VMA apart from threshold pace', () => {
    const metrics = {
      [METRIC_TYPE.VMA]: 18,
      [METRIC_TYPE.PACE_THRESHOLD]: 14.4,
    };
    expect(
      getTargetIntensity(
        {
          targetType: WORKOUT_TARGET_TYPE.PACE,
          targetValue: 1,
          metricType: METRIC_TYPE.VMA,
        },
        metrics,
      ).value,
    ).toBeCloseTo(5);
  });
});

describe('step estimates on threshold targets', () => {
  it('runs a distance at a share of threshold pace', () => {
    const step = {
      stepType: WORKOUT_STEP_TYPE.STEADY,
      durationType: WORKOUT_DURATION_TYPE.DISTANCE,
      durationValue: 1000,
      targets: [
        {
          targetType: WORKOUT_TARGET_TYPE.PACE,
          targetValue: 1,
          metricType: METRIC_TYPE.PACE_THRESHOLD,
        },
      ],
    };
    // 14.4 km/h = 4 m/s: 1 km in 250 s
    expect(
      estimateStepDurationFromDistance(
        step,
        { [METRIC_TYPE.PACE_THRESHOLD]: 14.4 },
        SPORT_TYPE.RUNNING,
      ),
    ).toBeCloseTo(250);
  });

  it('places a share of threshold heart rate in the matching zone', () => {
    const zones = [
      {
        trainingZoneId: 1,
        type: TRAINING_ZONE_TYPE.HEARTRATE,
        index: 0,
        min: 100,
        max: 140,
      },
      {
        trainingZoneId: 2,
        type: TRAINING_ZONE_TYPE.HEARTRATE,
        index: 1,
        min: 141,
        max: 170,
      },
      // 5:00/km and 4:00/km
      {
        trainingZoneId: 3,
        type: TRAINING_ZONE_TYPE.PACE,
        index: 0,
        min: 5,
        max: 5,
      },
      {
        trainingZoneId: 4,
        type: TRAINING_ZONE_TYPE.PACE,
        index: 1,
        min: 4,
        max: 4,
      },
    ];
    const step = {
      durationType: WORKOUT_DURATION_TYPE.TIME,
      durationValue: 600,
      targets: [
        {
          targetType: WORKOUT_TARGET_TYPE.HEARTRATE,
          targetValue: 0.95,
          metricType: METRIC_TYPE.HR_THRESHOLD,
        },
      ],
    };
    // 95% of 160 bpm = 152 bpm: zone 2, 4:00/km. Read as a share of HR max
    // (190 bpm), it would be 180 bpm and match no zone.
    expect(
      estimateStepDistanceFromDuration(
        step,
        { [METRIC_TYPE.HR_THRESHOLD]: 160 },
        SPORT_TYPE.RUNNING,
        zones,
      ),
    ).toBeCloseTo(2500);
  });
});

const target = (
  targetType: WORKOUT_TARGET_TYPE,
  values: { value?: number; min?: number; max?: number },
  metricType?: METRIC_TYPE,
) => ({
  targetType,
  targetValue: values.value,
  targetMin: values.min,
  targetMax: values.max,
  metricType,
});

describe('getTargetIntensity defaults', () => {
  it.each([0.5, 1, 2, 4])(
    'reads a pace of %d m/s without metric as absolute',
    (speed) => {
      expect(
        getTargetIntensity(
          target(WORKOUT_TARGET_TYPE.PACE, {
            value: speed,
            min: speed,
            max: speed,
          }),
          { [METRIC_TYPE.VMA]: 18 },
        ),
      ).toEqual({ value: speed, min: speed, max: speed });
    },
  );

  it.each([METRIC_TYPE.VMA, METRIC_TYPE.PACE_THRESHOLD])(
    'reads a pace with metric %s as a share of that pace in m/s',
    (metricType) => {
      const result = getTargetIntensity(
        target(WORKOUT_TARGET_TYPE.PACE, { min: 0.8, max: 1 }, metricType),
        { [metricType]: 18 },
      );

      expect(result.min).toBeCloseTo(4);
      expect(result.max).toBeCloseTo(5);
    },
  );

  it('gives no speed for a pace that is a share of a power metric', () => {
    expect(
      getTargetIntensity(
        target(
          WORKOUT_TARGET_TYPE.PACE,
          { value: 0.9 },
          METRIC_TYPE.CRITICAL_POWER_RUNNING,
        ),
        { [METRIC_TYPE.CRITICAL_POWER_RUNNING]: 300 },
      ),
    ).toEqual({ value: null, min: null, max: null });
  });

  it('reads a heart rate share without metric against HR max', () => {
    expect(
      getTargetIntensity(
        target(WORKOUT_TARGET_TYPE.HEARTRATE, { value: 0.8 }),
        {
          [METRIC_TYPE.HR_MAX]: 200,
        },
      ).value,
    ).toBeCloseTo(160);
  });

  it('reads a power share without metric against cycling FTP', () => {
    expect(
      getTargetIntensity(target(WORKOUT_TARGET_TYPE.POWER, { value: 0.9 }), {
        [METRIC_TYPE.FTP_CYCLING]: 300,
      }).value,
    ).toBeCloseTo(270);
  });

  it('keeps absolute heart rate and power values', () => {
    expect(
      getTargetIntensity(
        target(WORKOUT_TARGET_TYPE.HEARTRATE, { value: 150 }),
        {
          [METRIC_TYPE.HR_MAX]: 200,
        },
      ).value,
    ).toBe(150);
    expect(
      getTargetIntensity(target(WORKOUT_TARGET_TYPE.POWER, { value: 250 }), {
        [METRIC_TYPE.FTP_CYCLING]: 300,
      }).value,
    ).toBe(250);
  });
});
