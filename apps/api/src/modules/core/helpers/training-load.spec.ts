import { MetricType } from '@openathlete/database';

import {
  addUtcDays,
  advanceFitness,
  calculateNormalizedPower,
  calculateTrimpFromAverage,
  calculateTrimpFromStream,
  calculateTss,
  calculateTssFromAverage,
  calculateTssFromStream,
  estimatePlannedSessionTrimp,
  estimatePlannedTrimp,
  getHeartRateProfile,
  getUtcWeekStart,
  startOfUtcDay,
  toUtcDateKey,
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

  it('returns 0 for an empty stream', () => {
    expect(calculateNormalizedPower([])).toBe(0);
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

  it('throws without power or time data', () => {
    expect(() => calculateTssFromStream({ time: [0, 1] }, 240)).toThrow(
      'Power or time data not available',
    );
    expect(() => calculateTssFromStream({ watts: [], time: [] }, 240)).toThrow(
      'Power or time data not available',
    );
  });
});

describe('calculateTssFromAverage', () => {
  it('scores a recorded weighted average and keeps its method', () => {
    const result = calculateTssFromAverage(200, 3600, 250, 'WEIGHTED_AVERAGE');
    expect(result.value).toBeCloseTo(64, 5);
    expect(result).toMatchObject({
      normalizedPower: 200,
      ftp: 250,
      intensityFactor: 0.8,
      duration: 3600,
      method: 'WEIGHTED_AVERAGE',
    });
  });

  it('defaults to the AVERAGE method', () => {
    expect(calculateTssFromAverage(200, 3600, 250).method).toBe('AVERAGE');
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
            values: [{ min: 180, max: 220, sports: ['RUNNING'] }],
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
