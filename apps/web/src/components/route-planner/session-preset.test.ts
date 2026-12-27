import { describe, expect, it } from 'vitest';

import {
  type CreateWorkoutStepDto,
  SPORT_TYPE,
  WORKOUT_DURATION_TYPE,
} from '@openathlete/shared';

import { DEFAULT_SETTINGS } from './planner-settings';
import {
  type PlannedSession,
  type SessionAthlete,
  sessionPreset,
  usualSpeed,
} from './session-preset';

const METRIC = { distance: 1000, elevation: 1 };
const IMPERIAL = { distance: 1609.344, elevation: 0.3048 };
const run: PlannedSession = {
  name: 'Run',
  sport: SPORT_TYPE.RUNNING,
  steps: [],
};
const stranger: SessionAthlete = { runs: [] };
const step = (change: Partial<CreateWorkoutStepDto>) =>
  ({
    stepType: 'WORK',
    durationType: 'TIME',
    durationValue: 600,
    targets: [],
    ...change,
  }) as CreateWorkoutStepDto;
const preset = (
  session: Partial<PlannedSession>,
  athlete = stranger,
  unit = METRIC,
) => sessionPreset({ ...run, ...session }, athlete, unit);

describe('sessionPreset', () => {
  it('takes the planned distance before anything else', () => {
    expect(
      preset({ goalDistance: 12_300, goalDuration: 3600, steps: [step({})] }),
    ).toMatchObject({
      settings: { distance: '12.3' },
      length: { from: 'goal' },
    });
    expect(
      preset({ goalDistance: 16_093 }, stranger, IMPERIAL).settings.distance,
    ).toBe('10');
  });

  it('adds up the steps of a workout, repeats included', () => {
    const steps = [
      step({
        durationType: WORKOUT_DURATION_TYPE.DISTANCE,
        durationValue: 2000,
      }),
      step({
        stepType: 'REPEAT',
        durationType: null,
        durationValue: null,
        repeatBlock: {
          repetitions: 5,
          childSteps: [
            step({
              durationType: WORKOUT_DURATION_TYPE.DISTANCE,
              durationValue: 1000,
            }),
          ],
        },
      } as Partial<CreateWorkoutStepDto>),
    ];
    expect(preset({ steps, goalDuration: 9999 })).toMatchObject({
      settings: { distance: '7' },
      length: { from: 'workout' },
    });
  });

  it("turns a duration into a length at the athlete's usual pace", () => {
    const runs = [2.5, 2.8, 3.4, 0, 25].map((averageSpeed) => ({
      averageSpeed,
    }));
    expect(preset({ goalDuration: 3600 }, { runs })).toMatchObject({
      settings: { distance: '10.1' },
      length: { from: 'duration', duration: 3600, speed: 2.8, usual: true },
    });
    // Steps with only a time are no more than a duration
    expect(preset({ steps: [step({})] }, { runs })).toMatchObject({
      settings: { distance: '1.7' },
      length: { duration: 600, usual: true },
    });
  });

  it('falls back to an easy pace without enough runs', () => {
    expect(usualSpeed([{ averageSpeed: 3 }, { averageSpeed: 3 }])).toBeNull();
    expect(preset({ goalDuration: 3600 })).toMatchObject({
      settings: { distance: '12' },
      length: { usual: false },
    });
  });

  it('leaves the form as it is when the session says nothing', () => {
    expect(preset({})).toEqual({
      settings: DEFAULT_SETTINGS,
      length: null,
      ascent: null,
      trailSport: false,
      words: [],
    });
  });

  it('puts the planned climbing before the text, and trails for the sport', () => {
    const session = {
      sport: SPORT_TYPE.TRAIL_RUNNING,
      description: 'hügelig, 900 hm',
    };
    expect(preset({ ...session, goalElevationGain: 500 })).toMatchObject({
      settings: {
        trail: true,
        terrain: 'custom',
        minAscent: '400',
        maxAscent: '600',
      },
      ascent: { from: 'goal' },
    });
    expect(preset(session)).toMatchObject({
      settings: { minAscent: '720', maxAscent: '1080' },
      ascent: { from: 'text' },
    });
  });

  it('reads the notes of steps inside a repeat', () => {
    const steps = [
      step({
        stepType: 'REPEAT',
        repeatBlock: {
          repetitions: 6,
          childSteps: [step({ notes: 'im Wald, hügelig' })],
        },
      } as Partial<CreateWorkoutStepDto>),
    ];
    expect(preset({ steps }).settings).toMatchObject({
      green: true,
      terrain: 'hilly',
    });
  });
});
