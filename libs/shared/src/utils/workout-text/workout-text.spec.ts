import { describe, expect, it } from 'vitest';

import type { CreateWorkoutStepDto } from '../../types/dtos/core/workout.dto';
import {
  WORKOUT_DURATION_TYPE as D,
  WORKOUT_STEP_TYPE as S,
  WORKOUT_TARGET_TYPE as T,
  TRAINING_ZONE_TYPE,
} from '../../types/misc';
import { METRIC_TYPE } from '../../types/misc/core/metric-type.enum';
import { SPORT_TYPE } from '../../types/misc/core/sport-type.enum';
import { parseWorkoutText } from './parse';
import { keepUnwrittenTargets, serializeWorkoutText } from './serialize';
import type { WorkoutTextZone } from './types';

// Zone ids as the database gives them: unrelated to the zone number
const zones: WorkoutTextZone[] = [
  ...[0, 1, 2, 3, 4].map((index) => ({
    trainingZoneId: 100 + index,
    type: TRAINING_ZONE_TYPE.HEARTRATE,
    index,
  })),
  ...[0, 1, 2, 3, 4, 5].map((index) => ({
    trainingZoneId: 200 + index,
    type: TRAINING_ZONE_TYPE.POWER,
    index,
  })),
  ...[0, 1, 2, 3, 4].map((index) => ({
    trainingZoneId: 300 + index,
    type: TRAINING_ZONE_TYPE.PACE,
    index,
  })),
];
const run = { sport: SPORT_TYPE.RUNNING, zones };
const ride = { sport: SPORT_TYPE.CYCLING, zones };
const swim = { sport: SPORT_TYPE.SWIMMING, zones };

const parse = (text: string, context = run) => parseWorkoutText(text, context);
const only = (text: string, context = run) => {
  const result = parse(text, context);
  expect(result.issues).toEqual([]);
  return result.steps;
};
const first = (text: string, context = run) => only(text, context)[0];
const errors = (text: string, context = run) =>
  parse(text, context).issues.filter((issue) => issue.severity === 'error');

describe('durations', () => {
  it.each([
    ['10m', 600],
    ["10'", 600],
    ['10’', 600],
    ['10min', 600],
    ['10 min', null],
    ["1'30", 90],
    ['1\'30"', 90],
    ['1m30', 90],
    ['1m30s', 90],
    ['90s', 90],
    ['30"', 30],
    ["30''", 30],
    ['1:30', 90],
    ['1h', 3600],
    ['1h30', 5400],
    ['1h30m', 5400],
    ['1:05:00', 3900],
    ['55min', 3300],
    ['2.5min', 150],
  ])('reads %s as %s seconds', (word, seconds) => {
    if (seconds === null) {
      expect(errors(`- ${word}`)).not.toEqual([]);
      return;
    }
    expect(first(`- ${word}`)).toMatchObject({
      durationType: D.TIME,
      durationValue: seconds,
    });
  });

  it.each([
    ['400m', 400],
    ['50m', 50],
    ['1km', 1000],
    ['1.5km', 1500],
    ['1,5km', 1500],
    ['10k', 10000],
    ['30mtr', 30],
    ['1mi', 1609.34],
    ['400', 400],
  ])('reads %s as %s metres', (word, meters) => {
    expect(first(`- ${word}`)).toMatchObject({
      durationType: D.DISTANCE,
      durationValue: meters,
    });
  });

  it('reads metres in the pool, even below 50', () => {
    expect(first('- 25m', swim)).toMatchObject({
      durationType: D.DISTANCE,
      durationValue: 25,
    });
    expect(first('- 100y', swim).durationValue).toBeCloseTo(91.44);
  });

  it('ends steps on the lap button, open, heart rate, calories or reps', () => {
    expect(first('- lap Z1').durationType).toBe(D.LAP_BUTTON);
    expect(first('- tour').durationType).toBe(D.LAP_BUTTON);
    expect(first('- okrążenie').durationType).toBe(D.LAP_BUTTON);
    expect(first('- ronde Z1').durationType).toBe(D.LAP_BUTTON);
    expect(first('- open').durationType).toBe(D.OPEN);
    expect(first('- hr<130')).toMatchObject({
      durationType: D.HR_BELOW,
      durationValue: 130,
    });
    expect(first('- 100kcal').durationType).toBe(D.CALORIES);
    expect(first('- 12reps').durationType).toBe(D.REPS);
  });
});

describe('targets', () => {
  it('maps zone numbers to the athlete zone ids, by sport', () => {
    expect(first('- 10m Z2').targets).toEqual([
      { targetType: T.ZONE, targetValue: 101 },
    ]);
    expect(first('- 10m Z2', ride).targets).toEqual([
      { targetType: T.ZONE, targetValue: 201 },
    ]);
    expect(first('- 10m Z3 Pace').targets).toEqual([
      { targetType: T.ZONE, targetValue: 302 },
    ]);
    expect(first('- 10m Z3 FC').targets?.[0].targetValue).toBe(102);
    expect(first('- 10m Z3 tętno').targets?.[0].targetValue).toBe(102);
    expect(first('- 10m Z3 HS').targets?.[0].targetValue).toBe(102);
  });

  it('falls back on a zone type the athlete has', () => {
    const onlyHr = zones.filter((z) => z.type === TRAINING_ZONE_TYPE.HEARTRATE);
    expect(
      first('- 10m Z2', { sport: SPORT_TYPE.CYCLING, zones: onlyHr }).targets,
    ).toEqual([{ targetType: T.ZONE, targetValue: 101 }]);
  });

  it('flags a zone the athlete does not have', () => {
    expect(errors('- 10m Z6')).toMatchObject([
      { code: 'zone_not_found', from: 6, to: 8 },
    ]);
    expect(
      errors('- 10m Z2', { sport: SPORT_TYPE.RUNNING, zones: [] }),
    ).toMatchObject([{ code: 'zone_not_found' }]);
    expect(errors('- 10m Z2-Z3')[0].code).toBe('zone_range');
  });

  it('reads percentages of the sport reference, or of the one named', () => {
    expect(first('- 3m 95%').targets).toEqual([
      { targetType: T.PACE, targetValue: 0.95, metricType: METRIC_TYPE.VMA },
    ]);
    expect(first('- 3m 95-105%', ride).targets).toEqual([
      {
        targetType: T.POWER,
        targetMin: 0.95,
        targetMax: 1.05,
        metricType: METRIC_TYPE.FTP_CYCLING,
      },
    ]);
    expect(first('- 3m 95 - 105 %', ride).targets?.[0]).toMatchObject({
      targetMin: 0.95,
      targetMax: 1.05,
    });
    expect(first('- 3m 80% HR').targets).toEqual([
      {
        targetType: T.HEARTRATE,
        targetValue: 0.8,
        metricType: METRIC_TYPE.HR_MAX,
      },
    ]);
    expect(first('- 3m 90% FTP').targets?.[0].metricType).toBe(
      METRIC_TYPE.FTP_RUNNING,
    );
    expect(first('- 3m 100%cp', ride).targets?.[0].metricType).toBe(
      METRIC_TYPE.CRITICAL_POWER_CYCLING,
    );
  });

  it('reads percentages of threshold heart rate and pace, as intervals.icu writes them', () => {
    expect(first('- 10m 88% LTHR').targets).toEqual([
      {
        targetType: T.HEARTRATE,
        targetValue: 0.88,
        metricType: METRIC_TYPE.HR_THRESHOLD,
      },
    ]);
    expect(first('- 10m 85-90%thr', ride).targets?.[0]).toMatchObject({
      targetType: T.HEARTRATE,
      targetMin: 0.85,
      targetMax: 0.9,
      metricType: METRIC_TYPE.HR_THRESHOLD,
    });
    expect(first('- 5m 95% Pace').targets).toEqual([
      {
        targetType: T.PACE,
        targetValue: 0.95,
        metricType: METRIC_TYPE.PACE_THRESHOLD,
      },
    ]);
    // A zone named by type still reads as a zone
    expect(first('- 5m Z3 Pace').targets).toEqual([
      { targetType: T.ZONE, targetValue: 302 },
    ]);
  });

  it('reads absolute values', () => {
    expect(first('- 3m 250w', ride).targets).toEqual([
      { targetType: T.POWER, targetValue: 250 },
    ]);
    expect(first('- 3m 240-260W', ride).targets).toEqual([
      { targetType: T.POWER, targetMin: 240, targetMax: 260 },
    ]);
    expect(first('- 3m 150-160bpm').targets).toEqual([
      { targetType: T.HEARTRATE, targetMin: 150, targetMax: 160 },
    ]);
    expect(first('- 3m 32km/h', ride).targets?.[0].targetValue).toBeCloseTo(
      8.8889,
    );
    expect(first('- 3m 90rpm', ride).targets).toEqual([
      { targetType: T.CADENCE, targetValue: 90 },
    ]);
    expect(first('- 3m RPE 7').targets).toEqual([
      { targetType: T.RPE, targetValue: 7 },
    ]);
    expect(first('- 3m rpe7').targets).toEqual([
      { targetType: T.RPE, targetValue: 7 },
    ]);
  });

  it('reads paces as speeds, slower bound as the minimum', () => {
    expect(first('- 1km 4:00/km').targets?.[0].targetValue).toBeCloseTo(4.1667);
    const range = first('- 1km 3:50-4:00/km').targets?.[0];
    expect(range?.targetMin).toBeCloseTo(4.1667);
    expect(range?.targetMax).toBeCloseTo(4.3478);
    expect(first('- 1km 4:00 /km').targets?.[0].targetValue).toBeCloseTo(
      4.1667,
    );
    expect(
      first('- 100m 1:40/100m', swim).targets?.[0].targetValue,
    ).toBeCloseTo(1);
  });

  it('stacks targets of different kinds, refuses two of one kind', () => {
    expect(first('- 10m 250w 90rpm', ride).targets).toHaveLength(2);
    expect(first('- 10m Z3 4:30/km').targets).toHaveLength(2);
    expect(errors('- 10m 250w 260w', ride)[0].code).toBe('duplicate_target');
    expect(errors('- 10m Z2 Z3')[0].code).toBe('duplicate_target');
  });

  it('refuses ramps rather than guessing them', () => {
    expect(errors('- 10m ramp 50-75%', ride)[0].code).toBe('ramp_unsupported');
  });
});

describe('labels, types and notes', () => {
  it('keeps the words before the duration as the name', () => {
    expect(first('- Côte 3m Z4')).toMatchObject({ name: 'Côte' });
    expect(first('- "Côte 200" 1m Z4')).toMatchObject({ name: 'Côte 200' });
    expect(first('- Série 2 3m Z4')).toMatchObject({ name: 'Série 2' });
  });

  it('reads the step type from the label, in every language', () => {
    expect(first('- Échauffement 15m Z2')).toMatchObject({
      stepType: S.WARMUP,
      name: null,
    });
    expect(first('- Warmup progressif 15m Z2')).toMatchObject({
      stepType: S.WARMUP,
      name: 'Warmup progressif',
    });
    expect(first('- Retour au calme 10m Z1').stepType).toBe(S.COOLDOWN);
    expect(first('- Riscaldamento 10m').stepType).toBe(S.WARMUP);
    expect(first('- Aquecimento 10m').stepType).toBe(S.WARMUP);
    expect(first('- Aufwärmen 10m').stepType).toBe(S.WARMUP);
    expect(first('- Auslaufen 10m Z1').stepType).toBe(S.COOLDOWN);
    expect(first('- Rozgrzewka 10m').stepType).toBe(S.WARMUP);
    expect(first('- Schłodzenie 10m Z1').stepType).toBe(S.COOLDOWN);
    expect(first('- Przerwa 2m Z1').stepType).toBe(S.INTERVAL_REST);
    expect(first('- Warming-up 10m').stepType).toBe(S.WARMUP);
    expect(first('- Uitlopen 10m Z1').stepType).toBe(S.COOLDOWN);
    expect(first('- Dribbelpauze 2m Z1').stepType).toBe(S.INTERVAL_REST);
    expect(first('- 10m Z2 intensity=cooldown').stepType).toBe(S.COOLDOWN);
  });

  it('takes the type of the section above', () => {
    const steps = only('Warmup\n- 10m Z1\n- 5m Z2\n\n- 20m Z3');
    expect(steps.map((step) => step.stepType)).toEqual([
      S.WARMUP,
      S.WARMUP,
      S.COOLDOWN,
    ]);
  });

  it('keeps what follows # as the note', () => {
    expect(first('- 10m Z2 # relâché, foulée courte')).toMatchObject({
      notes: 'relâché, foulée courte',
      durationValue: 600,
    });
  });

  it('frames a session: warm-up first, cool-down last', () => {
    const steps = only('- 15m Z2\n- 6x(1km Z4 / 2m Z1)\n- 10m Z1');
    expect(steps.map((step) => step.stepType)).toEqual([
      S.WARMUP,
      S.REPEAT,
      S.COOLDOWN,
    ]);
    expect(only('- 1h Z2')[0].stepType).toBe(S.STEADY);
    expect(only('- 20m Z2\n- 20m Z3').map((step) => step.stepType)).toEqual([
      S.STEADY,
      S.STEADY,
    ]);
  });
});

describe('repeats', () => {
  const shape = (steps: CreateWorkoutStepDto[]): unknown =>
    steps.map((step) =>
      step.repeatBlock
        ? [step.repeatBlock.repetitions, shape(step.repeatBlock.childSteps)]
        : `${step.stepType}:${step.durationValue}`,
    );

  it('reads Intervals.icu blocks, up to the blank line', () => {
    const steps = only('- 10m Z1\n\nMain set 5x\n- 3m Z4\n- 2m Z1\n\n- 10m Z1');
    expect(steps[1]).toMatchObject({ stepType: S.REPEAT, name: 'Main set' });
    expect(shape(steps)).toEqual([
      'WARMUP:600',
      [5, ['INTERVAL_ACTIVE:180', 'INTERVAL_REST:120']],
      'COOLDOWN:600',
    ]);
  });

  it('writes a repeat name once, without the count it ends with', () => {
    const repeat = (name: string): CreateWorkoutStepDto[] => [
      {
        orderIndex: 0,
        stepType: S.REPEAT,
        name,
        durationType: 'OPEN',
        repeatBlock: {
          repetitions: 5,
          childSteps: only('- 3m Z4'),
        },
      } as CreateWorkoutStepDto,
    ];
    const header = (name: string) =>
      serializeWorkoutText(repeat(name), run).split('\n')[0];

    expect(header('Main set 5x')).toBe('Main set 5x');
    expect(header('Main set 5 ×')).toBe('Main set 5x');
    expect(header('Box')).toBe('Box 5x');
    expect(header('x')).toBe('x 5x');

    // A long run of digits must not take quadratic time
    const started = Date.now();
    header(`${'0'.repeat(50_000)}!`);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('reads indented blocks, which end at the dedent', () => {
    const steps = only('5x\n  - 3m Z4\n  - 2m Z1\n- 10m Z1');
    expect(shape(steps)).toEqual([
      [5, ['INTERVAL_ACTIVE:180', 'INTERVAL_REST:120']],
      'COOLDOWN:600',
    ]);
  });

  it('reads repeats on one line', () => {
    expect(shape(only('- 6x(400m Z5 / 200m Z1)'))).toEqual([
      [6, ['INTERVAL_ACTIVE:400', 'INTERVAL_REST:200']],
    ]);
    expect(shape(only('6 x (400m Z5, 200m Z1)'))).toEqual([
      [6, ['INTERVAL_ACTIVE:400', 'INTERVAL_REST:200']],
    ]);
    expect(shape(only("- 10x400m 3:20/km r1'30"))).toEqual([
      [10, ['INTERVAL_ACTIVE:400', 'INTERVAL_REST:90']],
    ]);
    expect(shape(only('- 10x30/30 Z5'))).toEqual([
      [10, ['INTERVAL_ACTIVE:30', 'INTERVAL_REST:30']],
    ]);
    expect(shape(only("- 8x1'/1'"))).toEqual([
      [8, ['INTERVAL_ACTIVE:60', 'INTERVAL_REST:60']],
    ]);
  });

  it('puts a recovery after the parentheses after the repeat', () => {
    expect(shape(only("- 3x(1km Z4 r2') r5'"))).toEqual([
      [3, ['INTERVAL_ACTIVE:1000', 'INTERVAL_REST:120']],
      'INTERVAL_REST:300',
    ]);
    expect(shape(parse("- 3x(10x30/30 Z5) r5'").steps)).toEqual([
      [30, ['INTERVAL_ACTIVE:30', 'INTERVAL_REST:30']],
      'INTERVAL_REST:300',
    ]);
  });

  it('expands repeats nested deeper than watches take', () => {
    const result = parse('- 2x(4x(30s Z5 / 30s Z1) / 3m Z1)');
    expect(result.issues).toMatchObject([
      { severity: 'warning', code: 'nested_repeat_expanded' },
    ]);
    expect(shape(result.steps)).toEqual([
      [4, ['INTERVAL_ACTIVE:30', 'INTERVAL_REST:30']],
      'INTERVAL_REST:180',
      [4, ['INTERVAL_ACTIVE:30', 'INTERVAL_REST:30']],
      'INTERVAL_REST:180',
    ]);
  });

  it('reads nested indented blocks the same way', () => {
    const steps = parse(
      '2x\n  4x\n    - 30s Z5\n    - 30s Z1\n  - 3m Z1',
    ).steps;
    expect(shape(steps)).toHaveLength(4);
  });

  it('calls a later, easier step of a repeat the recovery', () => {
    const types = (text: string) =>
      only(text)[0].repeatBlock?.childSteps.map((step) => step.stepType);
    expect(types('- 5x(1km 3:30/km / 1km 4:30/km)')).toEqual([
      S.INTERVAL_ACTIVE,
      S.INTERVAL_REST,
    ]);
    expect(types('- 5x(1km Z4 / 1km Z4)')).toEqual([
      S.INTERVAL_ACTIVE,
      S.INTERVAL_ACTIVE,
    ]);
    expect(types('- 5x(1m Z5 / 1m)')).toEqual([
      S.INTERVAL_ACTIVE,
      S.INTERVAL_REST,
    ]);
  });

  it('refuses empty repeats, unclosed parentheses and too many repetitions', () => {
    expect(errors('5x\n\n- 10m')[0].code).toBe('empty_repeat');
    expect(errors('- 5x(3m Z4 / 2m Z1')[0].code).toBe('unclosed_paren');
    expect(errors('- 120x(30s / 30s)')[0].code).toBe('repetitions_range');
  });
});

describe('errors', () => {
  it('points at the word it cannot read, and drops the step', () => {
    const result = parse('- 10m Z2 vite\n- 5m Z1');
    expect(result.issues).toEqual([
      expect.objectContaining({
        code: 'unknown_token',
        line: 0,
        from: 9,
        to: 13,
        text: 'vite',
      }),
    ]);
    expect(result.steps).toHaveLength(1);
  });

  it('wants a duration on every step', () => {
    expect(errors('- Z2')[0].code).toBe('missing_duration');
    expect(errors('- Footing tranquille')[0]).toMatchObject({
      code: 'missing_duration',
      line: 0,
    });
  });

  it('skips comments and free titles, warning about titles', () => {
    const result = parse('# Séance du mardi\n// pour le groupe\nTitre\n- 10m');
    expect(result.steps).toHaveLength(1);
    expect(result.issues).toMatchObject([{ code: 'ignored_line', line: 2 }]);
  });

  it('reads a step written without its dash', () => {
    expect(only('10m Z2')).toHaveLength(1);
  });
});

describe('serialize', () => {
  const roundTrip = (
    text: string,
    context = run,
    locale: 'en' | 'fr' | 'de' | 'pl' | 'nl' = 'en',
  ) => {
    const steps = only(text, context);
    const written = serializeWorkoutText(steps, { ...context, locale });
    expect(only(written, context)).toEqual(steps);
    // Writing again what was read gives the same text
    expect(
      serializeWorkoutText(only(written, context), { ...context, locale }),
    ).toBe(written);
    return written;
  };

  it('writes a classic session the way people type it', () => {
    expect(
      roundTrip('- 15m Z2\n- 6x(1km 3:20-3:30/km / 2m Z1)\n- 10m Z1'),
    ).toBe('- 15m Z2\n\n6x\n- 1km 3:20-3:30/km\n- 2m Z1\n\n- 10m Z1');
  });

  it('writes type words only where the reading would differ', () => {
    expect(
      roundTrip('- 10m Z2\n- 20m Z3 intensity=warmup\n- 5m Z1', run, 'fr'),
    ).toBe('- 10m Z2\n- Échauffement 20m Z3\n- 5m Z1');
    expect(roundTrip('- 5x(3m Z4 / effort 2m Z1)')).toBe(
      '5x\n- 3m Z4\n- Interval 2m Z1',
    );
    expect(
      roundTrip('- 10m Z2\n- 20m Z3 intensity=warmup\n- 5m Z1', run, 'de'),
    ).toBe('- 10m Z2\n- Aufwärmen 20m Z3\n- 5m Z1');
    expect(
      roundTrip('- 10m Z2\n- 20m Z3 intensity=warmup\n- 5m Z1', run, 'pl'),
    ).toBe('- 10m Z2\n- Rozgrzewka 20m Z3\n- 5m Z1');
    expect(
      roundTrip('- 10m Z2\n- 20m Z3 intensity=cooldown\n- 5m Z1', run, 'nl'),
    ).toBe('- 10m Z2\n- Cooling-down 20m Z3\n- 5m Z1');
  });

  it('keeps names, notes and every kind of target', () => {
    roundTrip('- Côte 3m Z4 Pace 180spm # pas courts');
    roundTrip('- "Côte 200" 1m 105% # 2 lignes');
    roundTrip('- Récup trot 2m intensity=active');
    roundTrip('- 3m 250w 90rpm\n- 3m 95-105%\n- 2m 32km/h\n- 10m 60% HR', ride);
    roundTrip('- 400m 1:40/100m\n- 4x(100m Z4 / 15s)', swim);
    roundTrip('- lap Z1\n- hr<130\n- 1h05m03s RPE4');
    roundTrip('Échauffement\n- 10m Z1\n- 1:05:00 Z2\n- 30mtr 85% HR');
    expect(roundTrip('- 10m 88% LTHR\n- 5m 95-100% Pace')).toBe(
      '- 10m 88% LTHR\n- 5m 95-100% Pace',
    );
  });

  it('writes durations and distances without ambiguity', () => {
    const steps: CreateWorkoutStepDto[] = [
      {
        stepType: S.STEADY,
        durationType: D.TIME,
        durationValue: 3300,
        targets: [],
      },
      {
        stepType: S.STEADY,
        durationType: D.TIME,
        durationValue: 4500,
        targets: [],
      },
      {
        stepType: S.STEADY,
        durationType: D.DISTANCE,
        durationValue: 30,
        targets: [],
      },
      {
        stepType: S.STEADY,
        durationType: D.DISTANCE,
        durationValue: 12500,
        targets: [],
      },
    ];
    const text = serializeWorkoutText(steps, run);
    expect(text).toBe('- Steady 55min\n- 1h15\n- 30mtr\n- Steady 12.5km');
    expect(only(text).map((step) => step.durationValue)).toEqual([
      3300, 4500, 30, 12500,
    ]);
  });
});

describe('serialize in imperial units', () => {
  const imperial = (context: typeof run) => ({
    ...context,
    unitSystem: 'IMPERIAL' as const,
  });
  /** Text typed by a coach, written for an imperial user, read again */
  const reread = (text: string, context = run) => {
    const steps = only(text, context);
    const written = serializeWorkoutText(steps, imperial(context));
    expect(only(written, context)).toEqual(steps);
    return written;
  };

  it('leaves steps planned in metric units as they are', () => {
    // 400 m is 437.4 yd and 5:00/km is 8:02.8/mi: written in either,
    // they would be saved changed by the editor reading every line again
    expect(reread('- 400m 5:00/km\n- 5km 4:10-4:20/km\n- 1km Z4')).toBe(
      '- 400m 5:00/km\n- 5km 4:10-4:20/km\n- 1km Z4',
    );
    expect(reread('- 10m 32km/h\n- 5m 30-34km/h', ride)).toBe(
      '- 10m 32km/h\n- 5m 30-34km/h',
    );
    expect(reread('- 400m 1:40/100m\n- 100m Z4', swim)).toBe(
      '- 400m 1:40/100m\n- 100m Z4',
    );
  });

  it('writes what was typed in imperial units in them', () => {
    expect(reread('- 1mi 8:00/mi\n- 0.25mi 7:00-7:15/mi\n- 3.1mi Z2')).toBe(
      '- 1mi 8:00/mi\n- 0.25mi 7:00-7:15/mi\n- 3.1mi Z2',
    );
    expect(reread('- 10m 20mph\n- 5m 18-21.5mph', ride)).toBe(
      '- 10m 20mph\n- 5m 18-21.5mph',
    );
    expect(reread('- 500yd Z2\n- 8x(100yd Z4 / 20s)', swim)).toBe(
      '- 500yd Z2\n\n8x\n- 100yd Z4\n- 20s',
    );
    // Strides in yards, not 0.06 mi
    expect(reread('- 4x(100yd / 1m)')).toBe('4x\n- 100yd\n- 1m');
  });

  it('keeps loads in the unit they read back exactly in', () => {
    const load = (targets: CreateWorkoutStepDto['targets']) =>
      serializeWorkoutText(
        [
          {
            stepType: S.STEADY,
            durationType: D.REPS,
            durationValue: 8,
            targets,
          },
        ],
        imperial(run),
      );
    // 60 kg is 132.28 lb: "132.3lb" would read back as 60.01 kg
    expect(load([{ targetType: T.WEIGHT, targetValue: 60 }])).toBe(
      '- 8reps 60kg',
    );
    // 135 lb typed in the target form, stored unrounded
    expect(
      load([{ targetType: T.WEIGHT, targetValue: 135 * 0.45359237 }]),
    ).toBe('- 8reps 135lb');
  });

  it('stays metric in metric units', () => {
    const steps = only('- 1mi 8:00/mi');
    expect(serializeWorkoutText(steps, run)).toBe('- 1.609km 4:58/km');
  });
});

describe('zone targets made on another athlete', () => {
  const named: WorkoutTextZone[] = [
    {
      trainingZoneId: 11,
      type: TRAINING_ZONE_TYPE.HEARTRATE,
      index: 0,
      name: 'Recovery',
    },
    {
      trainingZoneId: 12,
      type: TRAINING_ZONE_TYPE.HEARTRATE,
      index: 1,
      name: 'Zone 2',
    },
  ];
  const context = { sport: SPORT_TYPE.RUNNING, zones: named };
  const step = (
    targets: CreateWorkoutStepDto['targets'],
  ): CreateWorkoutStepDto => ({
    stepType: S.STEADY,
    durationType: D.TIME,
    durationValue: 1200,
    targets,
  });
  const foreign = (name: string) => ({
    targetType: T.ZONE,
    targetValue: 999,
    zoneReference: { type: TRAINING_ZONE_TYPE.HEARTRATE, name },
  });

  it('writes the zone of the same name', () => {
    expect(serializeWorkoutText([step([foreign('zone 2')])], context)).toBe(
      '- 20m Z2',
    );
  });

  it('keeps a target the text cannot write when the text reads back', () => {
    const before = [step([foreign('Threshold')])];
    const text = serializeWorkoutText(before, context);
    expect(text).toBe('- 20m');
    const after = parseWorkoutText(text, context).steps;
    expect(keepUnwrittenTargets(before, after, context)[0].targets).toEqual([
      foreign('Threshold'),
    ]);
  });

  it('writes a target known by its zone name only, and keeps no open one', () => {
    const byName = { ...foreign('Zone 2'), targetValue: null };
    expect(serializeWorkoutText([step([byName])], context)).toBe('- 20m Z2');
    const open = step([{ targetType: T.OPEN }]);
    expect(
      keepUnwrittenTargets(
        [open],
        parseWorkoutText('- 20m', context).steps,
        context,
      )[0].targets,
    ).toEqual([]);
  });

  it('keeps them inside repeats, and lets a written target of the type win', () => {
    const repeat = (child: CreateWorkoutStepDto): CreateWorkoutStepDto => ({
      stepType: S.REPEAT,
      repeatBlock: { repetitions: 3, childSteps: [child] },
    });
    const before = [repeat(step([foreign('Threshold')]))];
    const kept = keepUnwrittenTargets(
      before,
      parseWorkoutText('3x\n- 20m 150bpm', context).steps,
      context,
    );
    expect(kept[0].repeatBlock?.childSteps?.[0].targets).toEqual([
      { targetType: T.HEARTRATE, targetValue: 150 },
      foreign('Threshold'),
    ]);
    const replaced = keepUnwrittenTargets(
      before,
      parseWorkoutText('3x\n- 20m Z1', context).steps,
      context,
    );
    expect(replaced[0].repeatBlock?.childSteps?.[0].targets).toEqual([
      { targetType: T.ZONE, targetValue: 11 },
    ]);
  });
});

describe('swimming steps', () => {
  const swim = { sport: SPORT_TYPE.SWIMMING, zones };

  it('reads and writes the stroke, drill and equipment', () => {
    const text = '- 100m stroke=breaststroke drill=kick equipment=pull_buoy';
    expect(errors(text, swim)).toEqual([]);
    const { steps } = parseWorkoutText(text, swim);
    expect(steps[0]).toMatchObject({
      swimStroke: 'BREASTSTROKE',
      swimDrill: 'KICK',
      swimEquipment: 'PULL_BUOY',
    });
    const written = serializeWorkoutText(steps, { ...swim, locale: 'en' });
    expect(parseWorkoutText(written, swim).steps).toEqual(steps);
  });

  it('refuses an unknown stroke', () => {
    expect(errors('- 100m stroke=doggy', swim)).not.toEqual([]);
  });
});

describe('an app language the text has no words for', () => {
  it('names the steps in English', () => {
    const steps = [{ stepType: S.WARMUP } as CreateWorkoutStepDto];
    const text = (locale: string) =>
      serializeWorkoutText(steps, { ...run, locale: locale as 'en' });
    expect(text('ja')).toBe(text('en'));
    expect(text('ja')).toContain('Warmup');
  });
});
