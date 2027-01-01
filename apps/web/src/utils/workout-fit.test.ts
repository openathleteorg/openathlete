import { Decoder, Stream } from '@garmin/fitsdk';
import { describe, expect, it } from 'vitest';

import type { Event } from '@openathlete/shared';

import { canExportWorkoutFit, workoutFit } from './workout-fit';

function session(sport: string, steps: unknown[]) {
  return {
    type: 'TRAINING',
    sport,
    eventId: 42,
    name: 'Watch test',
    workout: { steps },
  } as unknown as Event;
}
const step = (
  durationType: string,
  durationValue: number | null,
  overrides = {},
) => ({
  stepType: 'STEADY',
  durationType,
  durationValue,
  orderIndex: 0,
  targets: [],
  ...overrides,
});
const repeat = (repetitions: number, childSteps: unknown[]) =>
  step('OPEN', null, {
    stepType: 'REPEAT',
    repeatBlock: { repetitions, childSteps },
  });
async function decode(event: Event, options = {}) {
  const bytes = await workoutFit(event, options);
  const decoder = new Decoder(Stream.fromByteArray(Array.from(bytes)));
  expect(decoder.isFIT()).toBe(true);
  expect(decoder.checkIntegrity()).toBe(true);
  const { messages, errors } = decoder.read();
  expect(errors).toEqual([]);
  expect(messages.fileIdMesgs?.[0].type).toBe('workout');
  expect(messages.activityMesgs).toBeUndefined();
  const steps = messages.workoutStepMesgs ?? [];
  expect(messages.workoutMesgs?.[0]).toMatchObject({
    numValidSteps: steps.length,
    wktName: event.name,
  });
  expect(steps.map((s) => s.messageIndex)).toEqual(steps.map((_, i) => i));
  return { workout: messages.workoutMesgs?.[0], steps };
}

// Reference vectors adapted from Garmin's FIT SDK Cookbook, WorkoutEncode,
// CreateRun800RepeatsWorkout and CreateBikeTempoWorkout. Use explicit ranges
// in place of device zone numbers so the file carries the athlete's targets.
// https://github.com/garmin/fit-csharp-sdk/blob/main/Cookbook/WorkoutEncode/Program.cs
describe('planned FIT workouts', () => {
  it('matches the Garmin 800 m repeat sequence with zero-based loop offsets', async () => {
    const distance = (meters: number, stepType: string, orderIndex: number) =>
      step('DISTANCE', meters, { stepType, orderIndex });
    const { workout, steps } = await decode(
      session('RUNNING', [
        distance(1000, 'COOLDOWN', 2),
        {
          ...repeat(5, [
            distance(200, 'INTERVAL_REST', 1),
            distance(800, 'INTERVAL_ACTIVE', 0),
          ]),
          orderIndex: 1,
        },
        distance(4000, 'WARMUP', 0),
      ]),
    );
    expect(workout?.sport).toBe('running');
    expect(steps).toMatchObject([
      { durationDistance: 4000, intensity: 'warmup' },
      { durationDistance: 800, intensity: 'interval' },
      { durationDistance: 200, intensity: 'rest' },
      {
        durationType: 'repeatUntilStepsCmplt',
        durationValue: 1,
        targetValue: 5,
        targetType: 'open',
      },
      { durationDistance: 1000, intensity: 'cooldown' },
    ]);
    expect(steps[3].intensity).toBeUndefined();
  });
  it('encodes the Garmin tempo ride with HR, watts, cadence and lap finish', async () => {
    const { workout, steps } = await decode(
      session('CYCLING', [
        step('TIME', 600, {
          stepType: 'WARMUP',
          targets: [
            { targetType: 'HEARTRATE', targetMin: 120, targetMax: 140 },
          ],
        }),
        step('TIME', 2400, {
          targets: [
            { targetType: 'POWER', targetMin: 200, targetMax: 240 },
            { targetType: 'CADENCE', targetMin: 80, targetMax: 90 },
          ],
        }),
        step('LAP_BUTTON', null, { stepType: 'COOLDOWN' }),
      ]),
    );
    expect(workout?.sport).toBe('cycling');
    expect(steps).toMatchObject([
      {
        durationTime: 600,
        targetType: 'heartRate',
        customTargetValueLow: 220,
        customTargetValueHigh: 240,
      },
      {
        durationTime: 2400,
        targetType: 'power',
        targetValue: 0,
        customTargetValueLow: 1200,
        customTargetValueHigh: 1240,
        secondaryTargetType: 'cadence',
        secondaryCustomTargetValueLow: 80,
        secondaryCustomTargetValueHigh: 90,
      },
      { durationType: 'open', intensity: 'cooldown' },
    ]);
  });
  it('preserves sets, reps, kilogram load, Garmin exercise IDs, cues and timed rests', async () => {
    const { workout, steps } = await decode(
      session('WEIGHT_TRAINING', [
        repeat(3, [
          step('REPS', 8, {
            stepType: 'INTERVAL_ACTIVE',
            exerciseRef: 'c:barbell-full-squat',
            name: 'Squat',
            tempo: '3-1-1-0',
            notes: 'Brace',
            targets: [
              { targetType: 'WEIGHT', targetValue: 62.5 },
              { targetType: 'RPE', targetValue: 8 },
            ],
          }),
          step('TIME', 90, { stepType: 'INTERVAL_REST' }),
        ]),
      ]),
    );
    expect(workout).toMatchObject({
      sport: 'training',
      subSport: 'strengthTraining',
    });
    expect(steps).toMatchObject([
      {
        durationType: 'reps',
        durationReps: 8,
        wktStepName: 'Squat',
        exerciseCategory: 'squat',
        exerciseName: 6,
        exerciseWeight: 62.5,
        weightDisplayUnit: 'kilogram',
        notes: 'Brace · 3-1-1-0 · RPE 8/10',
      },
      { durationTime: 90, intensity: 'rest' },
      { durationValue: 0, targetValue: 3 },
    ]);
  });
  it('keeps pace in m/s and converts percentage and zone prescriptions', async () => {
    const { steps } = await decode(
      session('RUNNING', [
        step('TIME', 90, {
          targets: [{ targetType: 'PACE', targetMin: 3.25, targetMax: 4 }],
        }),
        step('TIME', 120, {
          targets: [
            {
              targetType: 'HEARTRATE',
              metricType: 'HR_MAX',
              targetValue: 0.85,
            },
          ],
        }),
        step('TIME', 60, { targets: [{ targetType: 'ZONE', targetValue: 8 }] }),
      ]),
      {
        zones: [
          {
            trainingZoneId: 8,
            type: 'PACE',
            values: [{ min: 5, max: 6, sports: ['RUNNING'] }],
          },
        ],
      },
    );
    expect(steps).toMatchObject([
      { customTargetSpeedLow: 3.25, customTargetSpeedHigh: 4 },
      { customTargetValueLow: 85 },
      { customTargetSpeedLow: 2.778, customTargetSpeedHigh: 3.333 },
    ]);
  });
  // FIT reserves zero plus the absolute-value offset for a percentage target.
  it.each([
    { type: 'HEARTRATE', sport: 'RUNNING', max: 131, low: 101, high: 231 },
    { type: 'POWER', sport: 'CYCLING', max: 140, low: 1001, high: 1140 },
  ])(
    'exports a $type zone starting at zero as an absolute range',
    async ({ type, sport, max, low, high }) => {
      const { steps } = await decode(
        session(sport, [
          step('TIME', 600, {
            stepType: 'WARMUP',
            targets: [{ targetType: 'ZONE', targetValue: 1 }],
          }),
        ]),
        {
          zones: [
            { trainingZoneId: 1, type, values: [{ min: 0, max, sports: [] }] },
          ],
        },
      );
      expect(steps[0]).toMatchObject({
        targetValue: 0,
        customTargetValueLow: low,
        customTargetValueHigh: high,
      });
    },
  );
  it.each([
    { type: 'HEARTRATE', min: -1, max: 131 },
    { type: 'POWER', min: 0, max: 0 },
    { type: 'HEARTRATE', min: 100, max: 90 },
    { type: 'PACE', min: 0, max: 6 },
  ])('rejects invalid $type zone bounds', async ({ type, min, max }) => {
    await expect(
      workoutFit(
        session('RUNNING', [
          step('TIME', 60, {
            targets: [{ targetType: 'ZONE', targetValue: 1 }],
          }),
        ]),
        {
          zones: [
            {
              trainingZoneId: 1,
              type,
              index: 1,
              name: 'Zone 1',
              values: [{ min, max, sports: [] }],
            },
          ],
        },
      ),
    ).rejects.toThrow();
  });
  it.each(['HEARTRATE', 'POWER'])(
    'rejects an absolute $type target of zero',
    async (type) => {
      await expect(
        workoutFit(
          session('RUNNING', [
            step('TIME', 60, {
              targets: [{ targetType: type, targetValue: 0 }],
            }),
          ]),
        ),
      ).rejects.toThrow();
    },
  );
  it.each([
    { type: 'HEARTRATE', sport: 'RUNNING' },
    { type: 'POWER', sport: 'CYCLING' },
    { type: 'POWER', sport: 'RUNNING' },
  ])(
    'reads a $type share without its metric as a percentage ($sport)',
    async ({ type, sport }) => {
      const { steps } = await decode(
        session(sport, [
          step('TIME', 60, {
            targets: [{ targetType: type, targetMin: 0.7, targetMax: 0.8 }],
          }),
        ]),
      );
      expect(steps[0]).toMatchObject({
        customTargetValueLow: 70,
        customTargetValueHigh: 80,
      });
    },
  );
  it('keeps FTP-relative watts distinct from absolute watts', async () => {
    const { steps } = await decode(
      session('CYCLING', [
        step('TIME', 30, {
          targets: [
            {
              targetType: 'POWER',
              metricType: 'FTP_CYCLING',
              targetMin: 0.88,
              targetMax: 0.94,
            },
          ],
        }),
      ]),
    );
    expect(steps[0]).toMatchObject({
      customTargetValueLow: 88,
      customTargetValueHigh: 94,
    });
  });
  it('retains a custom exercise name without inventing a Garmin exercise', async () => {
    const { steps } = await decode(
      session('STRENGTH', [
        step('REPS', 12, { name: 'Custom lift', exerciseRef: 'u:5' }),
      ]),
    );
    expect(steps[0].wktStepName).toBe('Custom lift');
    expect(steps[0].exerciseCategory).toBeUndefined();
  });
  it('keeps the order of a superset with a single rest between rounds', async () => {
    const { steps } = await decode(
      session('STRENGTH', [
        step('OPEN', null, {
          stepType: 'REPEAT',
          repeatBlock: {
            kind: 'SUPERSET',
            repetitions: 3,
            childSteps: [
              step('REPS', 8, { name: 'Pull up', orderIndex: 0 }),
              step('TIME', 30, { name: 'Plank', orderIndex: 1 }),
              step('TIME', 60, { stepType: 'INTERVAL_REST', orderIndex: 2 }),
            ],
          },
        }),
      ]),
    );
    expect(steps).toMatchObject([
      { durationReps: 8, wktStepName: 'Pull up' },
      { durationTime: 30, wktStepName: 'Plank' },
      { durationTime: 60, intensity: 'rest' },
      { durationValue: 0, targetValue: 3 },
    ]);
  });
  it('uses the actual athlete reference and preserves Unicode exercise names', async () => {
    const { steps } = await decode(
      session('RUNNING', [
        step('TIME', 180, {
          name: '進行走',
          targets: [
            { targetType: 'PACE', metricType: 'VMA', targetValue: 0.9 },
          ],
        }),
      ]),
      { metrics: { VMA: { value: 16 } } },
    );
    expect(steps[0]).toMatchObject({
      wktStepName: '進行走',
      customTargetSpeedLow: 4,
      customTargetSpeedHigh: 4,
    });
  });
  it('excludes recordings, empty plans and other sports', () => {
    const run = session('RUNNING', [step('TIME', 60)]);
    expect(canExportWorkoutFit({ ...run, type: 'ACTIVITY' } as Event)).toBe(
      false,
    );
    expect(canExportWorkoutFit(session('RUNNING', []))).toBe(false);
    expect(canExportWorkoutFit(session('SWIMMING', [step('TIME', 60)]))).toBe(
      false,
    );
  });
  it.each([
    [step('TIME', 0)],
    [step('TIME', NaN)],
    [repeat(3, [])],
    [repeat(4, [repeat(2, [step('TIME', 20)])])],
    [step('TIME', 60, { targets: [{ targetType: 'ZONE', targetValue: 999 }] })],
    [
      step('TIME', 60, {
        targets: [{ targetType: 'PACE', metricType: 'VMA', targetValue: 0.9 }],
      }),
    ],
    [step('REPS', 1.5)],
    [
      step('REPS', 8, {
        targets: [{ targetType: 'WEIGHT', targetValue: 700 }],
      }),
    ],
    [
      step('OPEN', null, {
        stepType: 'REPEAT',
        repeatBlock: {
          kind: 'EMOM',
          repetitions: 3,
          childSteps: [step('REPS', 5)],
        },
      }),
    ],
  ])('rejects invalid or unrepresentable prescriptions', async (input) => {
    await expect(workoutFit(session('STRENGTH', [input]))).rejects.toThrow();
  });
  it('counts the loop instruction against the step budget', async () => {
    const steps = Array.from({ length: 99 }, () => step('TIME', 1));
    await expect(
      workoutFit(session('RUNNING', [...steps, repeat(2, [step('TIME', 1)])])),
    ).rejects.toThrow('limit');
  });
});
