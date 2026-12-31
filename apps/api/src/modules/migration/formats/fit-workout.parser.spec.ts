import {
  METRIC_TYPE,
  SPORT_TYPE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import { parseFitWorkout } from './fit-workout.parser';
import { WorkoutFileError } from './imported-workout';

// The SDK is native ESM, which Jest's VM cannot load: take Node's copy
jest.mock('@garmin/fitsdk', () =>
  process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  ),
);
const { Encoder, Profile } = process
  .getBuiltinModule('module')
  .createRequire(__filename)('@garmin/fitsdk');

/**
 * Builds a workout FIT the way exporters write it. Main fields carry raw
 * profile values: milliseconds, centimetres, bpm + 100, watts + 1000, mm/s.
 */
function fitWorkout(
  workout: Record<string, unknown>,
  steps: Record<string, unknown>[],
): Uint8Array {
  const encoder = new Encoder();
  encoder.onMesg(Profile.MesgNum.FILE_ID, {
    type: 'workout',
    manufacturer: 'development',
    product: 0,
    serialNumber: 1,
  });
  encoder.onMesg(Profile.MesgNum.WORKOUT, {
    ...workout,
    numValidSteps: steps.length,
  });
  steps.forEach((step, messageIndex) =>
    encoder.onMesg(Profile.MesgNum.WORKOUT_STEP, { messageIndex, ...step }),
  );
  return encoder.close();
}

describe('parseFitWorkout', () => {
  it('keeps cadence alongside the primary watts prescription', () => {
    const ride = parseFitWorkout(
      fitWorkout({ sport: 'cycling' }, [
        {
          durationType: 'time',
          durationValue: 2400000,
          targetType: 'power',
          targetValue: 0,
          customTargetValueLow: 1200,
          customTargetValueHigh: 1240,
          secondaryTargetType: 'cadence',
          secondaryTargetValue: 0,
          secondaryCustomTargetValueLow: 85,
          secondaryCustomTargetValueHigh: 95,
        },
      ]),
    );
    expect(ride.steps[0].targets).toMatchObject([
      { targetType: 'POWER', targetMin: 200, targetMax: 240 },
      { targetType: 'CADENCE', targetMin: 85, targetMax: 95 },
    ]);
  });

  it('reads the mass of a set in kilograms regardless of the watch display unit', () => {
    const lift = parseFitWorkout(
      fitWorkout({ sport: 'training', subSport: 'strengthTraining' }, [
        {
          durationType: 'reps',
          durationValue: 8,
          targetType: 'open',
          exerciseWeight: 62.5,
          weightDisplayUnit: 'pound',
        },
      ]),
    );
    expect(lift.steps[0]).toMatchObject({
      durationType: 'REPS',
      durationValue: 8,
      targets: [{ targetType: 'WEIGHT', targetValue: 62.5 }],
    });
  });

  it('reads a run with bpm, pace, % max HR and a repeat block', () => {
    const workout = parseFitWorkout(
      fitWorkout({ wktName: 'Track 6 x 400', sport: 'running' }, [
        {
          wktStepName: 'Warm up',
          durationType: 'time',
          durationValue: 900_000,
          targetType: 'heartRate',
          targetValue: 0,
          customTargetValueLow: 230,
          customTargetValueHigh: 245,
          intensity: 'warmup',
        },
        {
          durationType: 'distance',
          durationValue: 40_000,
          targetType: 'speed',
          targetValue: 0,
          customTargetValueLow: 5000,
          customTargetValueHigh: 5200,
          intensity: 'active',
          notes: 'Relaxed shoulders',
        },
        {
          durationType: 'time',
          durationValue: 90_000,
          targetType: 'heartRate',
          targetValue: 0,
          customTargetValueLow: 60,
          customTargetValueHigh: 70,
          intensity: 'rest',
        },
        {
          durationType: 'repeatUntilStepsCmplt',
          durationValue: 1,
          targetType: 'open',
          targetValue: 6,
        },
        { durationType: 'open', targetType: 'open', intensity: 'cooldown' },
      ]),
    );

    expect(workout.name).toBe('Track 6 x 400');
    expect(workout.sport).toBe(SPORT_TYPE.RUNNING);
    expect(workout.warnings).toEqual([]);
    expect(workout.steps.map((s) => s.stepType)).toEqual([
      WORKOUT_STEP_TYPE.WARMUP,
      WORKOUT_STEP_TYPE.REPEAT,
      WORKOUT_STEP_TYPE.COOLDOWN,
    ]);

    const [warmup, repeat, cooldown] = workout.steps;
    expect(warmup).toMatchObject({
      name: 'Warm up',
      durationType: WORKOUT_DURATION_TYPE.TIME,
      durationValue: 900,
      targets: [
        {
          targetType: WORKOUT_TARGET_TYPE.HEARTRATE,
          targetMin: 130,
          targetMax: 145,
          metricType: null,
        },
      ],
    });
    expect(repeat.repeatBlock?.repetitions).toBe(6);
    const [fast, easy] = repeat.repeatBlock!.childSteps;
    expect(fast).toMatchObject({
      stepType: WORKOUT_STEP_TYPE.INTERVAL_ACTIVE,
      durationType: WORKOUT_DURATION_TYPE.DISTANCE,
      durationValue: 400,
      notes: 'Relaxed shoulders',
      targets: [
        { targetType: WORKOUT_TARGET_TYPE.PACE, targetMin: 5, targetMax: 5.2 },
      ],
    });
    expect(easy).toMatchObject({
      stepType: WORKOUT_STEP_TYPE.INTERVAL_REST,
      targets: [
        {
          targetType: WORKOUT_TARGET_TYPE.HEARTRATE,
          targetMin: 0.6,
          targetMax: 0.7,
          metricType: METRIC_TYPE.HR_MAX,
        },
      ],
    });
    expect(cooldown.durationType).toBe(WORKOUT_DURATION_TYPE.LAP_BUTTON);
  });

  it('reads power as FTP shares or watts, and zones as text', () => {
    const workout = parseFitWorkout(
      fitWorkout({ wktName: 'Bike', sport: 'cycling' }, [
        {
          durationType: 'time',
          durationValue: 300_000,
          targetType: 'power',
          targetValue: 0,
          customTargetValueLow: 88,
          customTargetValueHigh: 94,
        },
        {
          durationType: 'time',
          durationValue: 60_000,
          targetType: 'power',
          targetValue: 0,
          customTargetValueLow: 1300,
          customTargetValueHigh: 1300,
        },
        {
          durationType: 'time',
          durationValue: 600_000,
          targetType: 'heartRate',
          targetValue: 2,
        },
      ]),
    );

    expect(workout.sport).toBe(SPORT_TYPE.CYCLING);
    const [sweetSpot, sprint, zone] = workout.steps;
    expect(sweetSpot.targets).toEqual([
      {
        targetType: WORKOUT_TARGET_TYPE.POWER,
        targetMin: 0.88,
        targetMax: 0.94,
        metricType: METRIC_TYPE.FTP_CYCLING,
      },
    ]);
    expect(sprint.targets).toEqual([
      {
        targetType: WORKOUT_TARGET_TYPE.POWER,
        targetValue: 300,
        metricType: null,
      },
    ]);
    expect(zone).toMatchObject({ targets: [], notes: 'HR zone 2' });
    expect(workout.warnings).toEqual([
      { code: 'zone_as_text', detail: 'HR 2' },
    ]);
  });

  it('writes out a repeat nested in a repeat, one level being all we hold', () => {
    const workout = parseFitWorkout(
      fitWorkout({ wktName: 'Nested', sport: 'running' }, [
        { durationType: 'time', durationValue: 30_000, intensity: 'active' },
        { durationType: 'time', durationValue: 30_000, intensity: 'rest' },
        {
          durationType: 'repeatUntilStepsCmplt',
          durationValue: 0,
          targetValue: 2,
        },
        { durationType: 'time', durationValue: 180_000, intensity: 'rest' },
        {
          durationType: 'repeatUntilStepsCmplt',
          durationValue: 0,
          targetValue: 3,
        },
      ]),
    );

    expect(workout.steps).toHaveLength(1);
    const block = workout.steps[0].repeatBlock!;
    expect(block.repetitions).toBe(3);
    expect(block.childSteps.map((s) => s.durationValue)).toEqual([
      30, 30, 30, 30, 180,
    ]);
    expect(workout.warnings).toEqual([{ code: 'nested_repeat_flattened' }]);
  });

  it('leaves a recording that names its workout to the activities', () => {
    // As a Wahoo ELEMNT writes it: the workout's name, none of its steps
    const encoder = new Encoder();
    encoder.onMesg(Profile.MesgNum.FILE_ID, {
      type: 'activity',
      manufacturer: 'wahooFitness',
      product: 0,
      serialNumber: 1,
    });
    encoder.onMesg(Profile.MesgNum.WORKOUT, { wktName: 'Sweet spot' });
    expect(() => parseFitWorkout(encoder.close())).toThrow(
      expect.objectContaining({ reason: 'not_this_format' }),
    );
  });

  it('refuses what is not a FIT file', () => {
    expect(() =>
      parseFitWorkout(new TextEncoder().encode('<workout_file/>')),
    ).toThrow(WorkoutFileError);
  });
});
