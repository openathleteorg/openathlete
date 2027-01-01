import { expect, it } from 'vitest';

import type { Event } from '@openathlete/shared';

import { parseFitWorkout } from '../../../api/src/modules/migration/formats/fit-workout.parser';
import { workoutFit } from './workout-fit';

it('round-trips planned runs, rides and strength sets through the OpenAthlete FIT importer', async () => {
  const step = (durationType: string, durationValue: number, extra = {}) => ({
    durationType,
    durationValue,
    orderIndex: 0,
    stepType: 'STEADY',
    targets: [],
    ...extra,
  });
  const repeat = (childSteps: unknown[], repetitions = 3) =>
    step('OPEN', 0, {
      stepType: 'REPEAT',
      orderIndex: 1,
      repeatBlock: { kind: 'REPEAT', childSteps, repetitions },
    });
  const sessions = [
    [
      'RUNNING',
      'Run 5x800',
      [
        step('DISTANCE', 4000, { stepType: 'WARMUP' }),
        repeat(
          [
            step('DISTANCE', 800, {
              stepType: 'INTERVAL_ACTIVE',
              targets: [{ targetType: 'PACE', targetMin: 3.2, targetMax: 3.6 }],
            }),
            step('DISTANCE', 200, { stepType: 'INTERVAL_REST', orderIndex: 1 }),
          ],
          5,
        ),
        step('DISTANCE', 1000, { stepType: 'COOLDOWN', orderIndex: 2 }),
      ],
    ],
    [
      'CYCLING',
      'Tempo ride',
      [
        step('TIME', 600, {
          stepType: 'WARMUP',
          targets: [
            { targetType: 'HEARTRATE', targetMin: 120, targetMax: 140 },
          ],
        }),
        step('TIME', 2400, {
          orderIndex: 1,
          targets: [
            { targetType: 'POWER', targetMin: 200, targetMax: 240 },
            { targetType: 'CADENCE', targetMin: 85, targetMax: 95 },
          ],
        }),
        step('LAP_BUTTON', 0, { orderIndex: 2, stepType: 'COOLDOWN' }),
      ],
    ],
    [
      'WEIGHT_TRAINING',
      'Squat 3x8',
      [
        repeat([
          step('REPS', 8, {
            name: 'Squat',
            stepType: 'INTERVAL_ACTIVE',
            exerciseRef: 'c:barbell-full-squat',
            targets: [{ targetType: 'WEIGHT', targetValue: 62.5 }],
          }),
          step('TIME', 90, { orderIndex: 1, stepType: 'INTERVAL_REST' }),
        ]),
      ],
    ],
  ] as const;
  for (const [sport, name, steps] of sessions) {
    const bytes = await workoutFit({
      type: 'TRAINING',
      eventId: 45,
      sport,
      name,
      workout: { steps },
    } as unknown as Event);
    const result = parseFitWorkout(bytes);
    expect(result.name).toEqual(name);
    expect(result.sport).toEqual(sport);
    expect(result.steps).toHaveLength(steps.length);
    expect(result.warnings).toEqual([]);
    if (sport === 'RUNNING') {
      expect(result.steps[1].repeatBlock).toMatchObject({
        repetitions: 5,
        childSteps: [
          {
            durationType: 'DISTANCE',
            durationValue: 800,
            targets: [{ targetType: 'PACE', targetMin: 3.2, targetMax: 3.6 }],
          },
          { durationValue: 200, stepType: 'INTERVAL_REST' },
        ],
      });
    } else if (sport === 'CYCLING') {
      expect(result.steps[1]).toMatchObject({
        durationValue: 2400,
        targets: [
          { targetType: 'POWER', targetMin: 200, targetMax: 240 },
          { targetType: 'CADENCE', targetMin: 85, targetMax: 95 },
        ],
      });
    } else {
      expect(result.steps[0].repeatBlock).toMatchObject({
        repetitions: 3,
        childSteps: [
          {
            durationType: 'REPS',
            durationValue: 8,
            name: 'Squat',
            targets: [{ targetType: 'WEIGHT', targetValue: 62.5 }],
          },
          {
            durationType: 'TIME',
            durationValue: 90,
            stepType: 'INTERVAL_REST',
          },
        ],
      });
    }
  }
});
