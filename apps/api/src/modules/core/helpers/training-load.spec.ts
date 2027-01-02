import { MetricType } from '@openathlete/database';
import {
  CreateWorkoutStepDto,
  SPORT_TYPE,
  TRAINING_ZONE_TYPE,
  parseWorkoutText,
} from '@openathlete/shared';

import {
  HeartRateProfile,
  InsufficientPowerCoverageError,
  PlannedTrimpEstimationInput,
  PlannedWorkoutStep,
  activityDayStart,
  addUtcDays,
  advanceFitness,
  calculateNormalizedPower,
  calculateTrimpFromAverage,
  calculateTrimpFromStream,
  calculateTss,
  calculateTssFromStream,
  estimatePlannedSessionTrimp,
  estimatePlannedTrimp,
  getHeartRateProfile,
  getUtcWeekStart,
  startOfUtcDay,
  toUtcDateKey,
  toZonedDateKey,
} from './training-load';

const HR_MAX = 190;
const HR_REST = 50;

describe('UTC date helpers', () => {
  it('keys a date by its UTC calendar day', () => {
    expect(toUtcDateKey(new Date('2026-05-04T23:30:00.000Z'))).toBe(
      '2026-05-04',
    );
  });

  it('truncates to UTC midnight', () => {
    expect(
      startOfUtcDay(new Date('2026-05-04T23:30:00.000Z')).toISOString(),
    ).toBe('2026-05-04T00:00:00.000Z');
  });

  it('adds whole UTC days across a DST change', () => {
    // Europe switches to summer time on 2026-03-29
    expect(
      addUtcDays(new Date('2026-03-28T00:00:00.000Z'), 2).toISOString(),
    ).toBe('2026-03-30T00:00:00.000Z');
  });

  it.each([
    ['2026-05-04T00:00:00.000Z', '2026-05-04T00:00:00.000Z'], // Monday
    ['2026-05-06T12:00:00.000Z', '2026-05-04T00:00:00.000Z'], // Wednesday
    ['2026-05-10T23:59:59.999Z', '2026-05-04T00:00:00.000Z'], // Sunday
    ['2026-05-11T00:00:00.000Z', '2026-05-11T00:00:00.000Z'], // next Monday
  ])('returns the UTC Monday of the week of %s', (input, expected) => {
    expect(getUtcWeekStart(new Date(input)).toISOString()).toBe(expected);
  });
});

describe('calculateTrimpFromAverage', () => {
  it('applies the male Banister formula', () => {
    const result = calculateTrimpFromAverage(150, 3600, HR_MAX, HR_REST);
    expect(result.value).toBeCloseTo(108.0954, 3);
    expect(result).toMatchObject({ avgHr: 150, duration: 3600 });
  });

  it('applies the female coefficients', () => {
    const result = calculateTrimpFromAverage(
      150,
      3600,
      HR_MAX,
      HR_REST,
      'female',
    );
    expect(result.value).toBeCloseTo(121.4991, 3);
  });

  it('returns 0 when average HR is at or below resting HR', () => {
    expect(calculateTrimpFromAverage(50, 3600, HR_MAX, HR_REST).value).toBe(0);
  });
});

describe('calculateTrimpFromStream', () => {
  it('matches the average-based TRIMP for a constant heart rate', () => {
    const time = Array.from({ length: 3601 }, (_, i) => i);
    const heartrate = time.map(() => 150);

    const result = calculateTrimpFromStream(
      { time, heartrate },
      HR_MAX,
      HR_REST,
    );

    expect(result.value).toBeCloseTo(108.0954, 3);
    expect(result.avgHr).toBe(150);
    expect(result.duration).toBe(3600);
  });

  it('ignores samples at or below resting HR', () => {
    const result = calculateTrimpFromStream(
      { time: [0, 60, 120], heartrate: [40, 40, 40] },
      HR_MAX,
      HR_REST,
    );
    expect(result).toMatchObject({ value: 0, avgHr: 0 });
  });

  it('counts a dropout at the mean load of the time measured', () => {
    const time = Array.from({ length: 3601 }, (_, i) => i);
    const whole = time.map(() => 150);
    const dropout = whole.map((hr, i) => (i >= 1200 && i < 1800 ? null : hr));
    const load = (heartrate: (number | null)[]) =>
      calculateTrimpFromStream({ time, heartrate }, HR_MAX, HR_REST);

    expect(load(dropout).value).toBeCloseTo(load(whole).value, 6);
    expect(load(dropout).avgHr).toBe(150);
  });

  it('is 0 when no heart rate was measured at all', () => {
    expect(
      calculateTrimpFromStream(
        { time: [0, 1, 2], heartrate: [null, null, null] },
        HR_MAX,
        HR_REST,
      ),
    ).toMatchObject({ value: 0, avgHr: 0 });
  });

  it('throws without heart rate data', () => {
    expect(() =>
      calculateTrimpFromStream({ time: [0, 1] }, HR_MAX, HR_REST),
    ).toThrow('Heart rate or time data not available');
  });
});

describe('calculateNormalizedPower', () => {
  it('returns the power itself for a constant effort', () => {
    const watts = Array.from({ length: 3600 }, () => 200);
    expect(calculateNormalizedPower(watts)).toBeCloseTo(200, 5);
  });

  it('over-weights hard efforts above the average power', () => {
    // 29.5 min at 100 W then a 30 s sprint at 400 W: NP must exceed the mean.
    const watts = [
      ...Array.from({ length: 1770 }, () => 100),
      ...Array.from({ length: 30 }, () => 400),
    ];
    const average = watts.reduce((sum, w) => sum + w, 0) / watts.length;
    expect(calculateNormalizedPower(watts)).toBeGreaterThan(average);
  });

  it('holds the 30 s window on a non-1 Hz stream when time is given', () => {
    const watts = Array.from({ length: 7200 }, () => 200);
    const time = watts.map((_, i) => i * 0.5);
    expect(calculateNormalizedPower(watts, time)).toBeCloseTo(200, 5);
  });

  it('keeps the sample exactly 30 s old in the window (closed span)', () => {
    // Boundary pin (review leftover): the time-based window is the CLOSED
    // interval [t - 30 s, t] — a sample exactly 30 s old is still in it — so
    // a 1 Hz stream holds 31 samples across the 30 s span. With the 400 W
    // spike at t = 30 s the last window averages (30 × 100 + 400) / 31, not
    // the 30 samples the sample-count fallback would keep.
    const time = Array.from({ length: 31 }, (_, i) => i);
    const watts = time.map(() => 100);
    watts[30] = 400;
    const lastWindowMean = (30 * 100 + 400) / 31;
    const expected = ((30 * 100 ** 4 + lastWindowMean ** 4) / 31) ** 0.25;
    expect(calculateNormalizedPower(watts, time)).toBeCloseTo(expected, 6);
  });

  it('leaves a dropout out instead of counting it as 0 W', () => {
    const time = Array.from({ length: 3600 }, (_, i) => i);
    const dropout = time.map((t) => (t >= 600 && t < 900 ? null : 200));
    expect(calculateNormalizedPower(dropout, time)).toBeCloseTo(200, 5);
    expect(calculateNormalizedPower(dropout)).toBeCloseTo(200, 5);
  });

  it('still counts a real 0 W sample', () => {
    const time = Array.from({ length: 3600 }, (_, i) => i);
    const coasting = time.map((t) => (t >= 600 && t < 900 ? 0 : 200));
    expect(calculateNormalizedPower(coasting, time)).toBeLessThan(199);
  });

  it('returns 0 without any power sample', () => {
    expect(calculateNormalizedPower([])).toBe(0);
    expect(calculateNormalizedPower([null, null], [0, 1])).toBe(0);
  });
});

describe('calculateTss', () => {
  it('computes IF² × hours × 100', () => {
    expect(calculateTss(240, 240, 3600)).toEqual({
      value: 100,
      intensityFactor: 1,
    });
    expect(calculateTss(200, 250, 3600).value).toBeCloseTo(64, 5);
  });

  it('returns 0 for unusable inputs instead of throwing', () => {
    expect(calculateTss(200, 0, 3600).value).toBe(0);
    expect(calculateTss(0, 240, 3600).value).toBe(0);
    expect(calculateTss(200, 240, 0).value).toBe(0);
    expect(calculateTss(Number.NaN, 240, 3600).value).toBe(0);
  });
});

describe('calculateTssFromStream', () => {
  it('scores a constant hour at FTP to 100 TSS', () => {
    const time = Array.from({ length: 3601 }, (_, i) => i);
    const watts = time.map(() => 240);
    const result = calculateTssFromStream({ watts, time }, 240);
    expect(result.value).toBeCloseTo(100, 3);
    expect(result).toMatchObject({
      normalizedPower: expect.closeTo(240, 3),
      ftp: 240,
      intensityFactor: expect.closeTo(1, 3),
      duration: 3600,
      method: 'STREAM',
    });
  });

  it('leaves a stop out of the duration', () => {
    // An hour at the café between 30 s and 3630 s
    const time = [0, 10, 20, 30, 3630, 3640, 3650];
    const watts = time.map(() => 200);
    const result = calculateTssFromStream({ watts, time }, 200);
    // The sample before the stop still stands for 15 s, as in the records
    expect(result.duration).toBe(65);
    expect(result.method).toBe('STREAM');
  });

  it('scores power over 80 % of the recorded time, and not below', () => {
    const time = Array.from({ length: 1001 }, (_, i) => i);
    const missing = (seconds: number) =>
      time.map((t) => (t < seconds ? null : 200));
    const result = calculateTssFromStream({ watts: missing(200), time }, 200);
    // The whole ride counts, not only the part with power
    expect(result.duration).toBe(1000);
    expect(result.normalizedPower).toBeCloseTo(200, 5);
    expect(() =>
      calculateTssFromStream({ watts: missing(201), time }, 200),
    ).toThrow(InsufficientPowerCoverageError);
  });

  it('counts coasting at 0 W as power data', () => {
    const time = Array.from({ length: 1001 }, (_, i) => i);
    const watts = time.map((t) => (t < 500 ? 0 : 200));
    expect(calculateTssFromStream({ watts, time }, 200).duration).toBe(1000);
  });

  it('weighs the missing power by time, a stop for 15 s at most', () => {
    // No power before an hour's stop: 15 s missing out of 115 s
    const time = [0, 3600, 3610, 3620, 3630, 3640, 3650, 3660, 3670, 3680];
    time.push(3690, 3700);
    const watts = time.map((t) => (t === 0 ? null : 200));
    expect(calculateTssFromStream({ watts, time }, 200).duration).toBe(115);
  });

  it('throws without power or time data', () => {
    expect(() => calculateTssFromStream({ time: [0, 1] }, 240)).toThrow(
      'Power or time data not available',
    );
    expect(() => calculateTssFromStream({ watts: [], time: [] }, 240)).toThrow(
      'Power or time data not available',
    );
  });
});

describe('estimatePlannedTrimp', () => {
  const profile = { hrMax: HR_MAX, hrRest: HR_REST, gender: 'male' as const };

  it('equals the TRIMP of the session done at the heart rate of its RPE', () => {
    // RPE 5/10: 60% of the heart rate reserve, 134 bpm
    expect(estimatePlannedTrimp(3600, 0.5, profile)).toBeCloseTo(
      calculateTrimpFromAverage(134, 3600, HR_MAX, HR_REST).value,
    );
  });

  it('grows with the effort and the duration', () => {
    const easy = estimatePlannedTrimp(3600, 0.3, profile)!;
    const hard = estimatePlannedTrimp(3600, 0.8, profile)!;
    expect(hard).toBeGreaterThan(easy * 2);
    expect(estimatePlannedTrimp(7200, 0.3, profile)).toBeCloseTo(easy * 2);
  });

  it('assumes a moderate effort without a target RPE', () => {
    expect(estimatePlannedTrimp(3600, null, profile)).toBeCloseTo(
      estimatePlannedTrimp(3600, 0.5, profile)!,
    );
  });

  it('clamps an RPE given on the wrong scale', () => {
    expect(estimatePlannedTrimp(3600, 8, profile)).toBeCloseTo(
      estimatePlannedTrimp(3600, 1, profile)!,
    );
  });

  it('cannot estimate a session without a duration or a valid profile', () => {
    expect(estimatePlannedTrimp(null, 0.5, profile)).toBeNull();
    expect(estimatePlannedTrimp(0, 0.5, profile)).toBeNull();
    expect(
      estimatePlannedTrimp(3600, 0.5, { ...profile, hrMax: HR_REST }),
    ).toBeNull();
  });
});

describe('estimatePlannedSessionTrimp', () => {
  const profile = { hrMax: HR_MAX, hrRest: HR_REST, gender: 'male' as const };
  const timedHrStep = (durationValue: number, hr: number) => ({
    durationType: 'TIME',
    durationValue,
    targets: [{ targetType: 'HEARTRATE', targetValue: hr }],
  });

  it('uses duration and the stored 0–1 RPE scale when no complete workout exists', () => {
    const result = estimatePlannedSessionTrimp({
      goalDuration: 3600,
      goalRpe: 0.5,
      profile,
    });
    expect(result).toMatchObject({ method: 'DURATION_RPE' });
    expect(result?.value).toBeCloseTo(
      estimatePlannedTrimp(3600, 0.5, profile)!,
    );
  });

  it('sums timed explicit-HR steps independently', () => {
    const result = estimatePlannedSessionTrimp({
      profile,
      workout: { steps: [timedHrStep(600, 120), timedHrStep(600, 170)] },
    });
    expect(result).toMatchObject({ method: 'WORKOUT_HR_TARGETS' });
    expect(result?.value).toBeCloseTo(
      calculateTrimpFromAverage(120, 600, HR_MAX, HR_REST).value +
        calculateTrimpFromAverage(170, 600, HR_MAX, HR_REST).value,
    );
    expect(result?.value).not.toBeCloseTo(
      calculateTrimpFromAverage(145, 1200, HR_MAX, HR_REST).value,
    );
  });

  it('uses the midpoint of a HR zone range and expands repeat blocks', () => {
    const result = estimatePlannedSessionTrimp({
      profile,
      sport: 'RUNNING',
      zones: [
        {
          trainingZoneId: 1,
          type: 'HEARTRATE',
          values: [{ min: 140, max: 160, sports: ['RUNNING'] }],
        },
      ],
      workout: {
        steps: [
          {
            durationType: 'TIME',
            repeatBlock: {
              repetitions: 3,
              childSteps: [
                {
                  durationType: 'TIME',
                  durationValue: 300,
                  targets: [{ targetType: 'ZONE', targetValue: 1 }],
                },
              ],
            },
          },
        ],
      },
    });
    expect(result?.value).toBeCloseTo(
      3 * calculateTrimpFromAverage(150, 300, HR_MAX, HR_REST).value,
    );
  });

  it('reads an open easiest zone at its top and caps an open hardest zone at HR max', () => {
    const inZone = (min: number, max: number) =>
      estimatePlannedSessionTrimp({
        profile,
        sport: 'RUNNING',
        zones: [
          {
            trainingZoneId: 1,
            type: 'HEARTRATE',
            values: [{ min, max, sports: [] }],
          },
        ],
        workout: {
          steps: [
            {
              durationType: 'TIME',
              durationValue: 600,
              targets: [{ targetType: 'ZONE', targetValue: 1 }],
            },
          ],
        },
      })?.value;
    const at = (hr: number) =>
      calculateTrimpFromAverage(hr, 600, HR_MAX, HR_REST).value;
    // The zones of the models, 0 to 250, and the default ones, 0 to 220
    expect(inZone(0, 142)).toBeCloseTo(at(142));
    expect(inZone(0, 131)).toBeCloseTo(at(131));
    expect(inZone(HR_REST, 142)).toBeCloseTo(at(142));
    expect(inZone(180, 250)).toBeCloseTo(at(185));
    expect(inZone(164, 220)).toBeCloseTo(at(177));
    // A zone within the athlete's range keeps its middle
    expect(inZone(161, HR_MAX)).toBeCloseTo(at(175.5));
    // Open on both sides, or out of reach: no effort to read
    expect(inZone(0, 250)).toBeUndefined();
    expect(inZone(0, 40)).toBeUndefined();
    expect(inZone(195, 250)).toBeUndefined();
  });

  it('supports HR targets expressed as a fraction of HR max or reserve', () => {
    const fromMax = estimatePlannedSessionTrimp({
      profile,
      workout: {
        steps: [
          {
            durationType: 'TIME',
            durationValue: 600,
            targets: [
              {
                targetType: 'HEARTRATE',
                targetValue: 0.8,
                metricType: 'HR_MAX',
              },
            ],
          },
        ],
      },
    });
    const fromReserve = estimatePlannedSessionTrimp({
      profile,
      workout: {
        steps: [
          {
            durationType: 'TIME',
            durationValue: 600,
            targets: [
              {
                targetType: 'HEARTRATE',
                targetValue: 0.6,
                metricType: 'HR_RESERVE',
              },
            ],
          },
        ],
      },
    });
    expect(fromMax?.value).toBeCloseTo(
      calculateTrimpFromAverage(152, 600, HR_MAX, HR_REST).value,
    );
    expect(fromReserve?.value).toBeCloseTo(
      calculateTrimpFromAverage(134, 600, HR_MAX, HR_REST).value,
    );
  });

  it('reads HR targets set as a share of threshold HR only when it is known', () => {
    const workout = {
      steps: [
        {
          durationType: 'TIME',
          durationValue: 600,
          targets: [
            {
              targetType: 'HEARTRATE',
              targetValue: 0.9,
              metricType: 'HR_THRESHOLD',
            },
          ],
        },
      ],
    };
    expect(
      estimatePlannedSessionTrimp({
        profile: { ...profile, hrThreshold: 170 },
        workout,
      })?.value,
    ).toBeCloseTo(calculateTrimpFromAverage(153, 600, HR_MAX, HR_REST).value);
    expect(estimatePlannedSessionTrimp({ profile, workout })).toBeNull();
  });

  it('uses female coefficients for structured estimates', () => {
    const result = estimatePlannedSessionTrimp({
      profile: { ...profile, gender: 'female' },
      workout: { steps: [timedHrStep(3600, 150)] },
    });
    expect(result?.value).toBeCloseTo(121.4991, 3);
  });

  it('rejects partial or unreadable workouts so they can reach AI estimation', () => {
    const partialWorkout = {
      steps: [
        timedHrStep(600, 150),
        { durationType: 'DISTANCE', durationValue: 1000, targets: [] },
      ],
    };
    expect(
      estimatePlannedSessionTrimp({ profile, workout: partialWorkout }),
    ).toBeNull();
    expect(
      estimatePlannedSessionTrimp({
        profile,
        workout: partialWorkout,
        goalDuration: 3600,
        goalRpe: 0.6,
      }),
    ).toBeNull();
  });

  it('rejects HR_REST as an explicit metric target type', () => {
    const result = estimatePlannedSessionTrimp({
      profile,
      workout: {
        steps: [
          {
            durationType: 'TIME',
            durationValue: 600,
            targets: [
              {
                targetType: 'HEARTRATE',
                targetValue: 0.8,
                metricType: 'HR_REST',
              },
            ],
          },
        ],
      },
    });
    expect(result).toBeNull();
  });

  it('rejects invalid inputs rather than applying population defaults', () => {
    expect(
      estimatePlannedSessionTrimp({
        profile: { ...profile, hrMax: HR_REST },
        goalDuration: 3600,
        goalRpe: 0.5,
      }),
    ).toBeNull();
    expect(
      estimatePlannedSessionTrimp({
        profile,
        goalDuration: 3600,
        goalRpe: null,
      }),
    ).toBeNull();
  });

  it('rejects HR targets and zones outside the athlete profile', () => {
    const outOfRangeStep = (target: {
      targetType: string;
      targetValue?: number;
    }) => ({
      steps: [
        {
          durationType: 'TIME',
          durationValue: 600,
          targets: [target],
        },
      ],
    });
    expect(
      estimatePlannedSessionTrimp({
        profile,
        workout: outOfRangeStep({ targetType: 'HEARTRATE', targetValue: 220 }),
      }),
    ).toBeNull();
    expect(
      estimatePlannedSessionTrimp({
        profile,
        sport: 'RUNNING',
        zones: [
          {
            trainingZoneId: 1,
            type: 'HEARTRATE',
            values: [{ min: 195, max: 220, sports: ['RUNNING'] }],
          },
        ],
        workout: outOfRangeStep({ targetType: 'ZONE', targetValue: 1 }),
      }),
    ).toBeNull();
  });

  it.each([
    [{ repetitions: 0, childSteps: [timedHrStep(60, 150)] }],
    [{ repetitions: 1.5, childSteps: [timedHrStep(60, 150)] }],
    [{ repetitions: 1, childSteps: [] }],
  ])('rejects an invalid repeat block', (repeatBlock) => {
    expect(
      estimatePlannedSessionTrimp({
        profile,
        workout: { steps: [{ durationType: 'TIME', repeatBlock }] },
      }),
    ).toBeNull();
  });

  it('rejects ambiguous and sport-inapplicable HR zones', () => {
    const targetWorkout = {
      steps: [
        {
          durationType: 'TIME',
          durationValue: 600,
          targets: [{ targetType: 'ZONE', targetValue: 1 }],
        },
      ],
    };
    expect(
      estimatePlannedSessionTrimp({
        profile,
        sport: 'RUNNING',
        workout: targetWorkout,
        zones: [
          {
            trainingZoneId: 1,
            type: 'HEARTRATE',
            values: [
              { min: 140, max: 150, sports: ['RUNNING'] },
              { min: 150, max: 160, sports: ['RUNNING'] },
            ],
          },
        ],
      }),
    ).toBeNull();
    expect(
      estimatePlannedSessionTrimp({
        profile,
        sport: 'RUNNING',
        workout: targetWorkout,
        zones: [
          {
            trainingZoneId: 1,
            type: 'HEARTRATE',
            values: [{ min: 140, max: 150, sports: ['CYCLING'] }],
          },
        ],
      }),
    ).toBeNull();
  });
});

describe('advanceFitness', () => {
  it('builds fatigue faster than fitness, and lets both decay at rest', () => {
    let state = { ctl: 0, atl: 0 };
    for (let day = 0; day < 7; day++) state = advanceFitness(state, 100);
    expect(state.atl).toBeGreaterThan(state.ctl);

    const rested = advanceFitness(state, 0);
    expect(rested.atl).toBeLessThan(state.atl);
    expect(rested.ctl).toBeLessThan(state.ctl);
    // Form (CTL - ATL) improves with rest
    expect(rested.ctl - rested.atl).toBeGreaterThan(state.ctl - state.atl);
  });

  it('reaches 1 - 1/e of a steady load after one time constant', () => {
    const after = (days: number) => {
      let state = { ctl: 0, atl: 0 };
      for (let day = 0; day < days; day++) state = advanceFitness(state, 100);
      return state;
    };
    expect(after(7).atl).toBeCloseTo(100 * (1 - Math.exp(-1)), 5);
    expect(after(42).ctl).toBeCloseTo(100 * (1 - Math.exp(-1)), 5);
  });
});

describe('getHeartRateProfile', () => {
  it('extracts latest HR_MAX and HR_REST and respects female gender', () => {
    const p = getHeartRateProfile(
      [
        { type: MetricType.HR_MAX, value: 185 },
        { type: MetricType.HR_MAX, value: 190 },
        { type: MetricType.HR_REST, value: 55 },
      ],
      'FEMALE',
    );
    expect(p).toEqual({
      hrMax: 185,
      hrRest: 55,
      gender: 'female',
    });
  });

  it('adds the latest threshold HR when there is one', () => {
    expect(
      getHeartRateProfile(
        [
          { type: MetricType.HR_MAX, value: 190 },
          { type: MetricType.HR_REST, value: 50 },
          { type: MetricType.HR_THRESHOLD, value: 172 },
        ],
        'MALE',
      ),
    ).toEqual({ hrMax: 190, hrRest: 50, hrThreshold: 172, gender: 'male' });
  });

  it('defaults gender to male for non-female or unspecified gender', () => {
    const p = getHeartRateProfile(
      [
        { type: MetricType.HR_MAX, value: 195 },
        { type: MetricType.HR_REST, value: 50 },
      ],
      null,
    );
    expect(p?.gender).toBe('male');
  });

  it('returns null if HR_MAX or HR_REST is missing', () => {
    expect(
      getHeartRateProfile([{ type: MetricType.HR_MAX, value: 195 }], 'MALE'),
    ).toBeNull();
    expect(
      getHeartRateProfile([{ type: MetricType.HR_REST, value: 50 }], 'MALE'),
    ).toBeNull();
    expect(getHeartRateProfile([], 'MALE')).toBeNull();
  });
});

describe('toZonedDateKey / activityDayStart', () => {
  const MONTREAL = 'America/Montreal';

  it('keeps a late-evening instant on the athlete local day', () => {
    // 23:30 in Montreal (EST, UTC-5) is already 04:30 the next day in UTC.
    const instant = new Date('2026-12-07T23:30:00-05:00');
    expect(toUtcDateKey(instant)).toBe('2026-12-08');
    expect(toZonedDateKey(instant, MONTREAL)).toBe('2026-12-07');
    expect(activityDayStart(instant, MONTREAL)).toEqual(
      new Date('2026-12-07T00:00:00.000Z'),
    );
  });

  it('handles daylight-time offsets', () => {
    // 23:30 in Montreal (EDT, UTC-4) in July.
    const instant = new Date('2026-07-15T23:30:00-04:00');
    expect(toZonedDateKey(instant, MONTREAL)).toBe('2026-07-15');
  });

  it('keeps the previous local day for early-UTC instants', () => {
    // 04:30 UTC is 23:30 the day before in Montreal.
    const instant = new Date('2026-12-08T04:30:00.000Z');
    expect(toZonedDateKey(instant, MONTREAL)).toBe('2026-12-07');
  });

  it('falls back to UTC when no zone is set', () => {
    const instant = new Date('2026-12-07T23:30:00-05:00');
    expect(toZonedDateKey(instant)).toBe('2026-12-08');
    expect(toZonedDateKey(instant, null)).toBe('2026-12-08');
    expect(activityDayStart(instant, undefined)).toEqual(
      new Date('2026-12-08T00:00:00.000Z'),
    );
    expect(activityDayStart(instant, null)).toEqual(
      new Date('2026-12-08T00:00:00.000Z'),
    );
  });

  it('falls back to UTC on an invalid zone instead of throwing', () => {
    const instant = new Date('2026-12-07T12:00:00.000Z');
    expect(toZonedDateKey(instant, 'Not/AZone')).toBe('2026-12-07');
    expect(activityDayStart(instant, 'Not/AZone')).toEqual(
      new Date('2026-12-07T00:00:00.000Z'),
    );
  });

  it('rolls over the year boundary', () => {
    // 23:30 on Dec 31 in Montreal is already Jan 1 in UTC.
    const instant = new Date('2026-12-31T23:30:00-05:00');
    expect(toUtcDateKey(instant)).toBe('2027-01-01');
    expect(toZonedDateKey(instant, MONTREAL)).toBe('2026-12-31');
    expect(activityDayStart(instant, MONTREAL)).toEqual(
      new Date('2026-12-31T00:00:00.000Z'),
    );
  });

  it('handles a half-hour offset zone', () => {
    // 02:00 in Kolkata (UTC+5:30) is 20:30 the previous day in UTC.
    const instant = new Date('2026-12-07T02:00:00+05:30');
    expect(toUtcDateKey(instant)).toBe('2026-12-06');
    expect(toZonedDateKey(instant, 'Asia/Kolkata')).toBe('2026-12-07');
  });
});

describe('estimatePlannedSessionTrimp with pace targets', () => {
  // The athlete of issue #258: threshold HR 168 at 3:20/km (18 km/h)
  const profile: HeartRateProfile = {
    hrMax: HR_MAX,
    hrRest: HR_REST,
    hrThreshold: 168,
    paceThreshold: 18,
    vma: 20.5,
    gender: 'male',
  };
  const hrZones = [
    [95, 120],
    [121, 130],
    [131, 144],
    [145, 160],
    [161, 190],
  ];
  // Decimal minutes per km, slow to fast
  const paceZones = [
    [4.6667, 6.6667],
    [4, 4.65],
    [3.6833, 3.9833],
    [3.4167, 3.6667],
    [2.5, 3.4],
  ];
  const zones = [
    ...hrZones.map(([min, max], index) => ({
      trainingZoneId: 10 + index,
      type: TRAINING_ZONE_TYPE.HEARTRATE,
      index,
      values: [{ min, max, sports: [] }],
    })),
    ...paceZones.map(([min, max], index) => ({
      trainingZoneId: 20 + index,
      type: TRAINING_ZONE_TYPE.PACE,
      index,
      values: [{ min, max, sports: [] }],
    })),
  ];

  /** The steps the session builder saves for this text, as stored */
  const persisted = (step: CreateWorkoutStepDto): PlannedWorkoutStep => ({
    durationType: step.durationType ?? 'OPEN',
    durationValue: step.durationValue,
    targets: step.targets ?? [],
    repeatBlock: step.repeatBlock && {
      repetitions: step.repeatBlock.repetitions,
      childSteps: step.repeatBlock.childSteps?.map(persisted),
    },
  });
  const workout = (text: string, sport = SPORT_TYPE.RUNNING) => {
    const result = parseWorkoutText(text, { sport, zones });
    expect(result.issues).toEqual([]);
    return { steps: result.steps.map(persisted) };
  };
  const estimate = (
    text: string,
    input: Partial<PlannedTrimpEstimationInput> = {},
  ) =>
    estimatePlannedSessionTrimp({
      sport: 'RUNNING',
      zones,
      profile,
      workout: workout(
        text,
        (input.sport as SPORT_TYPE | undefined) ?? SPORT_TYPE.RUNNING,
      ),
      ...input,
    });

  const trimp = (hr: number, seconds: number) =>
    calculateTrimpFromAverage(hr, seconds, HR_MAX, HR_REST).value;
  /** Share of HR reserve in proportion to speed, through threshold */
  const hrAt = (speed: number) =>
    HR_REST +
    Math.min(1, (((168 - HR_REST) / (HR_MAX - HR_REST)) * speed) / (18 / 3.6)) *
      (HR_MAX - HR_REST);
  /** The same line read the other way: the speed a heart rate brings */
  const speedAt = (hr: number) =>
    ((18 / 3.6) * ((hr - HR_REST) / (HR_MAX - HR_REST))) /
    ((168 - HR_REST) / (HR_MAX - HR_REST));
  const MILE = 1609.34;
  const perMile = (minutes: number, seconds: number) =>
    Math.round((MILE / (minutes * 60 + seconds)) * 10000) / 10000;

  describe('the workouts of the issue', () => {
    it('keeps the loads it already had', () => {
      expect(estimate("- 6x(6'10 Z4 / 2' Z1)")).toEqual({
        value: expect.closeTo(77.6, 0),
        method: 'WORKOUT_HR_TARGETS',
      });
      expect(estimate("- 10' Z4")?.value).toBeCloseTo(19.1, 1);
    });

    it('lets a heart rate target win over a pace on the same step', () => {
      expect(estimate("- 10' Z4 4:30/km")).toEqual(estimate("- 10' Z4"));
    });

    it('reads mile repeats at a pace close to their timed heart rate equivalent', () => {
      const result = estimate("- 6x(1mi 6:10/mi / 2' 9:00/mi)");
      expect(result?.method).toBe('WORKOUT_PACE_TARGETS');
      const fast = perMile(6, 10);
      const easy = perMile(9, 0);
      expect(result?.value).toBeCloseTo(
        6 * (trimp(hrAt(fast), MILE / fast) + trimp(hrAt(easy), 120)),
        6,
      );
      // 6:10/mi is this athlete's Z4 by heart rate, as 6'10 is a mile at it
      const reference = estimate("- 6x(6'10 Z4 / 2' Z1)")!.value;
      expect(result!.value / reference).toBeGreaterThan(0.9);
      expect(result!.value / reference).toBeLessThan(1.1);
    });

    it('times a distance at a heart rate at the pace that heart rate brings', () => {
      // Z4 is 145-160 bpm, Z1 95-120
      const result = estimate("- 6x(1mi Z4 / 2' Z1)");
      expect(result?.method).toBe('WORKOUT_PACE_TARGETS');
      expect(result?.value).toBeCloseTo(
        6 * (trimp(152.5, MILE / speedAt(152.5)) + trimp(107.5, 120)),
        6,
      );
      // Close to the same repeats set in pace and in time
      const reference = estimate("- 6x(6'10 Z4 / 2' Z1)")!.value;
      expect(result!.value / reference).toBeGreaterThan(0.9);
      expect(result!.value / reference).toBeLessThan(1.1);
    });

    it('reads an absolute pace in m/s', () => {
      expect(estimate("- 10' 4:30/km")).toEqual({
        value: expect.closeTo(trimp(hrAt(1000 / 270), 600), 3),
        method: 'WORKOUT_PACE_TARGETS',
      });
    });

    it('reads a pace zone in minutes per km', () => {
      const [slow, fast] = paceZones[3].map((pace) => 1000 / (pace * 60));
      expect(estimate("- 10' Z4pace")?.value).toBeCloseTo(
        trimp(hrAt((slow + fast) / 2), 600),
        6,
      );
    });

    it('reads a share of VMA in km/h', () => {
      expect(estimate("- 10' 95% VMA")?.value).toBeCloseTo(
        trimp(hrAt((0.95 * 20.5) / 3.6), 600),
        6,
      );
    });
  });

  it('reads a share of threshold pace', () => {
    const steps = workout("- 10' 90% Pace").steps;
    expect(steps[0].targets).toEqual([
      expect.objectContaining({ metricType: 'PACE_THRESHOLD' }),
    ]);
    expect(estimate("- 10' 90% Pace")?.value).toBeCloseTo(
      trimp(hrAt((0.9 * 18) / 3.6), 600),
      6,
    );
  });

  it('times a distance at its pace, in miles as in kilometres', () => {
    expect(estimate('- 1mi 6:10/mi')?.value).toBeCloseTo(
      estimate("- 6'10 6:10/mi")!.value,
      2,
    );
    expect(estimate('- 2km 4:00/km')?.value).toBeCloseTo(
      estimate("- 8' 4:00/km")!.value,
      3,
    );
  });

  it('times a distance at its pace and reads its heart rate target', () => {
    expect(estimate('- 1mi Z4 6:10/mi')).toEqual({
      value: expect.closeTo(trimp(152.5, MILE / perMile(6, 10)), 6),
      method: 'WORKOUT_PACE_TARGETS',
    });
  });

  it('reads a session planned in distances with heart rate warm-up and cool-down', () => {
    // Z2 is 121-130 bpm
    const work = 1000 / 330;
    expect(estimate('- 2km Z2\n- 8km 5:30/km\n- 2km Z2')).toEqual({
      value: expect.closeTo(
        2 * trimp(125.5, 2000 / speedAt(125.5)) +
          trimp(hrAt(work), 8000 / work),
        3,
      ),
      method: 'WORKOUT_PACE_TARGETS',
    });
  });

  it('times a distance at a heart rate from VMA without a threshold pair', () => {
    const vmaOnly = { ...profile, paceThreshold: undefined };
    const atVma = (hr: number) =>
      ((20.5 / 3.6) * (hr - HR_REST)) / (HR_MAX - HR_REST);
    expect(estimate('- 10km Z2', { profile: vmaOnly })?.value).toBeCloseTo(
      trimp(125.5, 10000 / atVma(125.5)),
      6,
    );
  });

  it('reads the middle of a range of paces or shares', () => {
    expect(estimate("- 10' 4:30-4:40/km")?.value).toBeCloseTo(
      trimp(hrAt((1000 / 270 + 1000 / 280) / 2), 600),
      3,
    );
    expect(estimate("- 10' 90-95% VMA")?.value).toBeCloseTo(
      trimp(hrAt((0.925 * 20.5) / 3.6), 600),
      6,
    );
  });

  it('stops at HR max beyond the pace the anchor allows', () => {
    expect(estimate("- 2' 110% VMA")?.value).toBeCloseTo(trimp(HR_MAX, 120), 6);
  });

  it('anchors on VMA at HR max without a threshold pair', () => {
    const vmaOnly = { ...profile, paceThreshold: undefined };
    const atVma = (speed: number) =>
      HR_REST + Math.min(1, speed / (20.5 / 3.6)) * (HR_MAX - HR_REST);
    expect(estimate("- 10' 4:30/km", { profile: vmaOnly })?.value).toBeCloseTo(
      trimp(atVma(1000 / 270), 600),
      3,
    );
    expect(
      estimate("- 10' 4:30/km", {
        profile: { ...profile, hrThreshold: undefined },
      })?.value,
    ).toBeCloseTo(trimp(atVma(1000 / 270), 600), 3);
  });

  it('gives null without the pace the target or the model needs', () => {
    const none = { ...profile, paceThreshold: undefined, vma: undefined };
    for (const text of [
      "- 10' 4:30/km",
      "- 10' Z4pace",
      "- 6x(1mi 6:10/mi / 2' 9:00/mi)",
      '- 1mi Z4',
    ]) {
      expect(estimate(text, { profile: none })).toBeNull();
    }
    // A threshold pace without its heart rate anchors nothing
    expect(
      estimate("- 10' 4:30/km", {
        profile: { ...none, hrThreshold: undefined, paceThreshold: 18 },
      }),
    ).toBeNull();
    // The share of a metric the athlete has not set
    expect(
      estimate("- 10' 95% VMA", { profile: { ...profile, vma: undefined } }),
    ).toBeNull();
    expect(
      estimate("- 10' 90% Pace", {
        profile: { ...profile, paceThreshold: undefined },
      }),
    ).toBeNull();
    // One step out of reach leaves the whole session to the fallback
    expect(estimate("- 10' Z4\n- 10' 4:30/km", { profile: none })).toBeNull();
  });

  it('reads paces in running only', () => {
    expect(estimate("- 10' 4:30/km", { sport: SPORT_TYPE.CYCLING })).toBeNull();
    // A heart rate gives no running speed on a bike
    expect(estimate('- 20km Z2', { sport: SPORT_TYPE.CYCLING })).toBeNull();
    expect(
      estimate('- 400m 1:40/100m', { sport: SPORT_TYPE.SWIMMING }),
    ).toBeNull();
    expect(
      estimate("- 10' 4:30/km", { sport: SPORT_TYPE.TRAIL_RUNNING }),
    ).not.toBeNull();
  });

  it('refuses conflicting paces and paces it cannot read', () => {
    expect(estimate("- 10' Z4pace 4:30/km")).toBeNull();
    const step = (target: Record<string, unknown>) =>
      estimatePlannedSessionTrimp({
        sport: 'RUNNING',
        profile,
        zones: [
          {
            trainingZoneId: 30,
            type: 'PACE',
            values: [{ min: 0, max: 4, sports: [] }],
          },
        ],
        workout: {
          steps: [
            {
              durationType: 'TIME',
              durationValue: 600,
              targets: [target as { targetType: string }],
            },
          ],
        },
      });
    // A zone open on its fast side
    expect(step({ targetType: 'ZONE', targetValue: 30 })).toBeNull();
    // A share of a power metric is no pace
    expect(
      step({ targetType: 'PACE', targetValue: 0.9, metricType: 'FTP_RUNNING' }),
    ).toBeNull();
    expect(step({ targetType: 'PACE', targetValue: 0 })).toBeNull();
    // An open step has no duration, whatever its pace
    expect(
      estimatePlannedSessionTrimp({
        sport: 'RUNNING',
        profile,
        workout: {
          steps: [
            {
              durationType: 'OPEN',
              targets: [{ targetType: 'PACE', targetValue: 3.7 }],
            },
          ],
        },
      }),
    ).toBeNull();
  });

  it('reads VMA and threshold pace from the metrics', () => {
    expect(
      getHeartRateProfile(
        [
          { type: MetricType.HR_MAX, value: 190 },
          { type: MetricType.HR_REST, value: 50 },
          { type: MetricType.VMA, value: 20.5 },
          { type: MetricType.PACE_THRESHOLD, value: 18 },
        ],
        'MALE',
      ),
    ).toEqual({
      hrMax: 190,
      hrRest: 50,
      vma: 20.5,
      paceThreshold: 18,
      gender: 'male',
    });
  });
});
