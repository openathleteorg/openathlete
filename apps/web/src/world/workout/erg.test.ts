import { describe, expect, it } from 'vitest';

import type { CreateWorkoutStepDto } from '@openathlete/shared';
import {
  WORKOUT_DURATION_TYPE as D,
  METRIC_TYPE,
  WORKOUT_STEP_TYPE as S,
  WORKOUT_TARGET_TYPE as T,
} from '@openathlete/shared';

import { type ErgContext, buildErgPlan } from './erg-plan';
import {
  adjustBias,
  advanceSession,
  currentGoal,
  initialSession,
  previousInterval,
  skipInterval,
  targetBand,
  targetPower,
  timeLeft,
} from './erg-session';

const context: ErgContext = {
  metrics: { [METRIC_TYPE.FTP_CYCLING]: { value: 250 } },
  powerZones: [
    { id: 41, minW: 190, maxW: 225 },
    { id: 45, minW: 300, maxW: 9999 },
  ],
};

const step = (
  stepType: S,
  seconds: number | null,
  targets: CreateWorkoutStepDto['targets'] = [],
  extra: Partial<CreateWorkoutStepDto> = {},
): CreateWorkoutStepDto => ({
  stepType,
  durationType: seconds === null ? D.LAP_BUTTON : D.TIME,
  durationValue: seconds,
  targets,
  ...extra,
});

/** 10 min warm-up 50-75 % FTP, 3 × (3 min at 300 W, 2 min Z2), 5 min free */
const session: CreateWorkoutStepDto[] = [
  step(S.WARMUP, 600, [
    {
      targetType: T.POWER,
      targetMin: 0.5,
      targetMax: 0.75,
      metricType: METRIC_TYPE.FTP_CYCLING,
    },
  ]),
  {
    stepType: S.REPEAT,
    targets: [],
    repeatBlock: {
      repetitions: 3,
      childSteps: [
        step(S.INTERVAL_ACTIVE, 180, [
          { targetType: T.POWER, targetValue: 300 },
        ]),
        step(S.INTERVAL_REST, 120, [{ targetType: T.ZONE, targetValue: 41 }]),
      ],
    },
  },
  step(S.COOLDOWN, 300, [{ targetType: T.HEARTRATE, targetMax: 140 }]),
];

describe('ERG plan', () => {
  const plan = buildErgPlan(session, context);

  it('expands the repeats', () => {
    expect(plan.intervals).toHaveLength(1 + 3 * 2 + 1);
    expect(plan.intervals[3].repeat).toEqual({ index: 2, count: 3 });
    expect(plan.timedSeconds).toBe(600 + 3 * 300 + 300);
  });

  it('turns fractions of FTP, watts and power zones into watts', () => {
    expect(plan.intervals[0].target).toEqual({
      kind: 'power',
      startW: 125,
      endW: 188,
      rangeW: [125, 188],
    });
    expect(plan.intervals[1].target).toMatchObject({ startW: 300, endW: 300 });
    expect(plan.intervals[2].target).toMatchObject({ startW: 208, endW: 208 });
  });

  it('holds the floor of an open top zone', () => {
    const top = buildErgPlan(
      [step(S.STEADY, 60, [{ targetType: T.ZONE, targetValue: 45 }])],
      context,
    );
    expect(top.intervals[0].target).toMatchObject({ startW: 300, endW: 300 });
  });

  it('leaves a step without power free, and shows its heart rate', () => {
    expect(plan.intervals[7].target).toEqual({ kind: 'free' });
    expect(plan.intervals[7].heartRateBpm).toEqual([140, 140]);
  });

  it('reads a lone fraction as a share of the cycling FTP', () => {
    const lone = buildErgPlan(
      [step(S.STEADY, 60, [{ targetType: T.POWER, targetValue: 0.9 }])],
      context,
    );
    expect(lone.intervals[0].target).toMatchObject({ startW: 225 });
  });
});

describe('ERG session', () => {
  const plan = buildErgPlan(session, context);

  it('ramps the warm-up', () => {
    let state = initialSession(plan);
    expect(targetPower(plan, state)).toBe(125);
    state = advanceSession(plan, state, 300, 0);
    expect(targetPower(plan, state)).toBe(157);
  });

  it('carries time over into the next interval', () => {
    let state = advanceSession(plan, initialSession(plan), 599, 0);
    state = advanceSession(plan, state, 3, 0);
    expect(state.index).toBe(1);
    expect(state.intervalElapsedS).toBeCloseTo(2);
    expect(targetPower(plan, state)).toBe(300);
  });

  it('lasts as long at any frame rate', () => {
    let coarse = initialSession(plan);
    let fine = initialSession(plan);
    for (let t = 0; t < 1000; t += 1)
      coarse = advanceSession(plan, coarse, 1, 0);
    for (let t = 0; t < 60000; t += 1)
      fine = advanceSession(plan, fine, 1 / 60, 0);
    expect(fine.index).toBe(coarse.index);
    expect(fine.intervalElapsedS).toBeCloseTo(coarse.intervalElapsedS, 3);
  });

  it('ends after the last interval', () => {
    const state = advanceSession(plan, initialSession(plan), 1800, 0);
    expect(state.finished).toBe(true);
    expect(targetPower(plan, state)).toBeNull();
  });

  it('waits for the rider on a lap-button step', () => {
    const manual = buildErgPlan(
      [step(S.STEADY, null, [{ targetType: T.POWER, targetValue: 200 }])],
      context,
    );
    let state = advanceSession(manual, initialSession(manual), 3600, 30000);
    expect(state.index).toBe(0);
    state = skipInterval(manual, state);
    expect(state.finished).toBe(true);
  });

  it('ends a distance step on the distance ridden', () => {
    const byDistance = buildErgPlan(
      [
        step(S.STEADY, null, [{ targetType: T.POWER, targetValue: 200 }], {
          durationType: D.DISTANCE,
          durationValue: 1000,
        }),
        step(S.STEADY, 60, [{ targetType: T.POWER, targetValue: 100 }]),
      ],
      context,
    );
    let state = advanceSession(byDistance, initialSession(byDistance), 50, 900);
    expect(state.index).toBe(0);
    state = advanceSession(byDistance, state, 10, 200);
    expect(state.index).toBe(1);
    expect(state.intervalDistanceM).toBeCloseTo(100);
    expect(state.intervalElapsedS).toBeCloseTo(5);
  });

  it('applies the bias and keeps it within ±50 %', () => {
    let state = advanceSession(plan, initialSession(plan), 610, 0);
    state = adjustBias(state, 0.05);
    expect(targetPower(plan, state)).toBe(315);
    for (let i = 0; i < 20; i += 1) state = adjustBias(state, -0.05);
    expect(state.bias).toBe(-0.5);
  });

  it('goes back to the start of the interval, or to the previous one', () => {
    let state = advanceSession(plan, initialSession(plan), 650, 0);
    state = previousInterval(plan, state);
    expect([state.index, state.intervalElapsedS]).toEqual([1, 0]);
    state = previousInterval(plan, state);
    expect(state.index).toBe(0);
  });
});

describe('targetBand', () => {
  const plan = buildErgPlan(session, context);

  it('holds a single target within 5 %', () => {
    const state = skipInterval(plan, initialSession(plan));
    expect(targetPower(plan, state)).toBe(300);
    expect(targetBand(plan, state)).toEqual([285, 315]);
  });

  it('scales with the intensity', () => {
    const state = adjustBias(skipInterval(plan, initialSession(plan)), 0.1);
    expect(targetBand(plan, state)).toEqual([314, 347]);
  });

  it('counts down a timed interval', () => {
    const state = advanceSession(plan, initialSession(plan), 100, 0);
    expect(timeLeft(plan, state)).toBe(500);
  });
});

describe('currentGoal', () => {
  // This morning's kind of session: heart rate zones, cadence drills
  const hrContext: ErgContext = {
    ...context,
    heartRateZones: [{ id: 7, min: 128, max: 145 }],
  };
  const plan = buildErgPlan(
    [
      step(S.WARMUP, 600, [{ targetType: T.ZONE, targetValue: 7 }]),
      step(S.INTERVAL_ACTIVE, 60, [
        { targetType: T.CADENCE, targetMin: 100, targetMax: 110 },
      ]),
      step(S.INTERVAL_ACTIVE, 60, [
        { targetType: T.HEARTRATE, targetValue: 150 },
      ]),
      step(S.INTERVAL_ACTIVE, 60, [{ targetType: T.POWER, targetValue: 200 }]),
      step(S.COOLDOWN, 60),
    ],
    hrContext,
  );
  const at = (index: number) =>
    currentGoal(plan, { ...initialSession(plan), index });

  it('reads a zone naming a heart rate zone as its bpm, in SIM', () => {
    expect(plan.intervals[0].target.kind).toBe('free');
    expect(at(0)).toEqual({ metric: 'heartRate', band: [128, 145] });
  });

  it('falls back on the cadence, widens a single value, prefers the power', () => {
    expect(at(1)).toEqual({ metric: 'cadence', band: [100, 110] });
    expect(at(2)).toEqual({ metric: 'heartRate', band: [145, 155] });
    expect(at(3)?.metric).toBe('power');
    expect(at(4)).toBeNull();
  });
});
