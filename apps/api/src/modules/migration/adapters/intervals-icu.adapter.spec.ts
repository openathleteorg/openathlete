import { MetricType } from '@openathlete/database';
import {
  METRIC_TYPE,
  SPORT_TYPE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import fixture from './__fixtures__/intervals-icu.json';
import {
  type IntervalsIcuExport,
  convertDoc,
  readIntervalsIcu,
} from './intervals-icu.adapter';

// Recorded from a test account of ours, filled with made-up workouts
const data = {
  ...fixture,
  today: '2026-12-01',
} as unknown as IntervalsIcuExport;

describe('readIntervalsIcu', () => {
  const bundle = readIntervalsIcu(data);

  it('brings the library, folder by folder', () => {
    expect(bundle.folders.map((f) => f.name).sort()).toEqual([
      'Seuil',
      'Workouts',
    ]);
    const byName = Object.fromEntries(bundle.templates.map((t) => [t.name, t]));
    const sst = byName['SST 3x10'];
    expect(sst.sport).toBe(SPORT_TYPE.CYCLING);
    expect(sst.plannedDuration).toBe(3900);
    expect(sst.steps.map((s) => s.stepType)).toEqual([
      WORKOUT_STEP_TYPE.WARMUP,
      WORKOUT_STEP_TYPE.REPEAT,
      WORKOUT_STEP_TYPE.COOLDOWN,
    ]);
    expect(sst.steps[0].targets).toEqual([
      {
        targetType: WORKOUT_TARGET_TYPE.POWER,
        targetMin: 0.5,
        targetMax: 0.75,
        metricType: METRIC_TYPE.FTP_CYCLING,
      },
    ]);
    const [on, off] = sst.steps[1].repeatBlock!.childSteps;
    expect(sst.steps[1].repeatBlock!.repetitions).toBe(3);
    expect(on).toMatchObject({
      stepType: WORKOUT_STEP_TYPE.INTERVAL_ACTIVE,
      durationValue: 600,
      targets: [
        { targetType: WORKOUT_TARGET_TYPE.POWER, targetValue: 0.9 },
        { targetType: WORKOUT_TARGET_TYPE.CADENCE, targetValue: 90 },
      ],
    });
    expect(off.stepType).toBe(WORKOUT_STEP_TYPE.INTERVAL_REST);
    // The text stays, as the athlete wrote it
    expect(sst.description).toContain('Main set 3x');
  });

  it('keeps threshold pace and LTHR targets, and zones as words', () => {
    const run = bundle.templates.find((t) => t.name === 'Seuil course 2x15')!;
    expect(run.sport).toBe(SPORT_TYPE.RUNNING);
    const [zone, repeat, lthr] = run.steps;
    expect(zone).toMatchObject({ targets: [], notes: 'Z2 Pace' });
    expect(repeat.repeatBlock!.childSteps[0].targets).toEqual([
      {
        targetType: WORKOUT_TARGET_TYPE.PACE,
        targetMin: 0.95,
        targetMax: 1,
        metricType: METRIC_TYPE.PACE_THRESHOLD,
      },
    ]);
    expect(lthr.targets).toEqual([
      {
        targetType: WORKOUT_TARGET_TYPE.HEARTRATE,
        targetValue: 0.75,
        metricType: METRIC_TYPE.HR_THRESHOLD,
      },
    ]);
  });

  it('plans the calendar workouts, past and coming, not the notes', () => {
    expect(
      bundle.sessions.map((s) => [s.date, s.time, s.name, s.sport]).sort(),
    ).toEqual([
      ['2026-11-20', '07:30', 'Footing passé', SPORT_TYPE.RUNNING],
      ['2026-12-08', null, 'VO2 5x3', SPORT_TYPE.CYCLING],
    ]);
  });

  it('brings wellness, and the thresholds of today', () => {
    expect(bundle.metrics).toEqual(
      expect.arrayContaining([
        { type: MetricType.WEIGHT, date: '2026-11-30', value: 70.4 },
        { type: MetricType.HR_REST, date: '2026-11-30', value: 48 },
        { type: MetricType.RMSSD, date: '2026-11-30', value: 62 },
        { type: MetricType.SLEEP_DURATION, date: '2026-11-30', value: 7.5 },
        { type: MetricType.FTP_CYCLING, date: '2026-12-01', value: 250 },
        { type: MetricType.HR_THRESHOLD, date: '2026-12-01', value: 167 },
        { type: MetricType.HR_MAX, date: '2026-12-01', value: 184 },
      ]),
    );
  });
});

describe('convertDoc', () => {
  it('keeps an absolute pace as a pace target, not as seconds in the notes', () => {
    const warnings: never[] = [];
    const [run, swim, odd] = convertDoc(
      {
        steps: [
          // 5:47-6:17 per km, as intervals.icu writes "- 65m 5:47-6:17/km Pace"
          { duration: 3900, pace: { units: 'secs/km', start: 347, end: 377 } },
          { distance: 400, pace: { units: 'secs/100m', value: 100 } },
          { duration: 60, pace: { units: 'secs/km', value: 0 } },
        ],
      },
      warnings,
      'test',
    );
    expect(run.notes).toBeNull();
    expect(run.targets).toEqual([
      {
        targetType: WORKOUT_TARGET_TYPE.PACE,
        targetMin: 2.653,
        targetMax: 2.882,
        metricType: null,
      },
    ]);
    expect(swim.targets).toEqual([
      {
        targetType: WORKOUT_TARGET_TYPE.PACE,
        targetValue: 1,
        metricType: null,
      },
    ]);
    // No speed comes out of zero seconds: the words stay
    expect(odd).toMatchObject({ targets: [], notes: '0 secs/km' });
    expect(warnings.map((w: { code: string }) => w.code)).toEqual([
      'unknown_element',
    ]);
  });

  it('writes out a repeat inside a repeat, and keeps unknown units as words', () => {
    const warnings: never[] = [];
    const steps = convertDoc(
      {
        steps: [
          {
            reps: 2,
            steps: [
              {
                reps: 3,
                steps: [{ duration: 30, power: { units: 'w', value: 400 } }],
              },
              { distance: 400, pace: { units: 'mins_km', value: 4 } },
            ],
          },
        ],
      },
      warnings,
      'test',
    );
    const block = steps[0].repeatBlock!;
    expect(block.repetitions).toBe(2);
    expect(block.childSteps).toHaveLength(4);
    expect(block.childSteps[0].targets).toEqual([
      {
        targetType: WORKOUT_TARGET_TYPE.POWER,
        targetValue: 400,
        metricType: null,
      },
    ]);
    expect(block.childSteps[3]).toMatchObject({
      durationType: WORKOUT_DURATION_TYPE.DISTANCE,
      durationValue: 400,
      notes: '4 mins_km',
    });
    expect(warnings.map((w: { code: string }) => w.code)).toEqual([
      'nested_repeat_flattened',
      'unknown_element',
    ]);
  });
});
