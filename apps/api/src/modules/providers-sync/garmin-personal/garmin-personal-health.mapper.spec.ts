import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MetricType } from '@openathlete/database';

import { mapPersonalHealth } from './garmin-personal-health.mapper';

// Synthetic responses shaped like the official Personal API datasets; no athlete data.
const date = '2026-12-05';
describe('Garmin Personal daily wellness mapping', () => {
  it.each([
    ['sleep', 9],
    ['heartRate', 1],
    ['hrv', 2],
    ['bodyBattery', 2],
    ['daily', 24],
    ['maxmet', 2],
    ['weight', 2],
    ['fitnessAge', 1],
  ] as const)('reads the anonymized recorded %s response', (dataset, count) => {
    // Dates/readings/identifiers are replaced; optional fields and envelope
    // shapes come from actual responses, and long sample arrays are truncated.
    const payload: unknown = JSON.parse(
      readFileSync(join(__dirname, 'fixtures', dataset + '.json'), 'utf8'),
    );
    const result = mapPersonalHealth(dataset, payload, '2000-01-01');
    expect(result.invalid).toBe(false);
    expect(result.metrics).toHaveLength(count);
  });
  it('keeps sleep in hours without rounding and includes measured zero stages', () => {
    const result = mapPersonalHealth(
      'sleep',
      {
        dailySleepDTO: {
          calendarDate: date,
          sleepTimeSeconds: 24600,
          deepSleepSeconds: 4680,
          lightSleepSeconds: 16200,
          remSleepSeconds: 3720,
          awakeSleepSeconds: 0,
          sleepScores: { overall: { value: 80 } },
        },
      },
      date,
    );
    expect(result.invalid).toBe(false);
    expect(result.metrics).toEqual(
      expect.arrayContaining([
        { type: MetricType.SLEEP_DURATION, value: 6 + 50 / 60 },
        { type: MetricType.SLEEP_REM_DURATION, value: 1 + 2 / 60 },
        { type: MetricType.SLEEP_AWAKE_DURATION, value: 0 },
        { type: MetricType.SLEEP_SCORE, value: 80 },
      ]),
    );
  });
  it('reads the flat sleep record returned by the Personal API as well as a wrapped record', () => {
    // Synthetic values with the flat shape observed at dailySleep; no personal payload.
    const dto = {
      calendarDate: date,
      sleepTimeSeconds: 24600,
      deepSleepSeconds: 4680,
      lightSleepSeconds: 16200,
      remSleepSeconds: 3720,
      awakeSleepSeconds: 0,
      sleepScores: { overall: { value: 80 } },
    };
    const flat = mapPersonalHealth('sleep', dto, date);
    const wrapped = mapPersonalHealth('sleep', { dailySleepDTO: dto }, date);
    expect(flat).toEqual(wrapped);
    expect(flat.invalid).toBe(false);
    expect(flat.metrics).toHaveLength(6);
    expect(flat.metrics).toContainEqual({
      type: MetricType.SLEEP_DURATION,
      value: 24600 / 3600,
    });
    expect(flat.metrics).toContainEqual({
      type: MetricType.SLEEP_REM_DURATION,
      value: 3720 / 3600,
    });
  });
  it('reports an unrecognized sleep envelope instead of silently treating it as an empty night', () => {
    expect(
      mapPersonalHealth('sleep', { message: 'unexpected response' }, date),
    ).toEqual({ metrics: [], invalid: true });
    expect(mapPersonalHealth('sleep', { dailySleepDTO: null }, date)).toEqual({
      metrics: [],
      invalid: false,
    });
  });
  it.each([false, true])(
    'treats Garmin null-date empty sleep records as missing, wrapped=%s',
    (wrapped) => {
      const dto = {
        calendarDate: null,
        sleepTimeSeconds: null,
        deepSleepSeconds: null,
        lightSleepSeconds: null,
        remSleepSeconds: null,
        awakeSleepSeconds: null,
        napTimeSeconds: null,
      };
      expect(
        mapPersonalHealth(
          'sleep',
          wrapped ? { dailySleepDTO: dto } : dto,
          date,
        ),
      ).toEqual({ metrics: [], invalid: false });
    },
  );
  it('does not turn absent, zero-duration or off-wrist stages into measurements', () => {
    expect(mapPersonalHealth('sleep', null, date).metrics).toEqual([]);
    expect(
      mapPersonalHealth(
        'sleep',
        { dailySleepDTO: { sleepTimeSeconds: 0, deepSleepSeconds: 0 } },
        date,
      ).metrics,
    ).toEqual([]);
    expect(
      mapPersonalHealth(
        'sleep',
        {
          dailySleepDTO: {
            sleepTimeSeconds: 3600,
            validation: 'OFF_WRIST',
            deepSleepSeconds: 0,
          },
        },
        date,
      ).metrics,
    ).toEqual([{ type: MetricType.SLEEP_DURATION, value: 1 }]);
  });
  it('maps charged and drained Body Battery without inventing missing totals', () => {
    expect(
      mapPersonalHealth(
        'bodyBattery',
        [{ date, charged: 60, drained: 45 }],
        date,
      ).metrics,
    ).toEqual([
      { type: MetricType.BODY_BATTERY_CHARGED, value: 60 },
      { type: MetricType.BODY_BATTERY_DRAINED, value: 45 },
    ]);
    expect(mapPersonalHealth('bodyBattery', [], date)).toEqual({
      metrics: [],
      invalid: false,
    });
    expect(
      mapPersonalHealth(
        'bodyBattery',
        [{ date, charged: null, drained: null }],
        date,
      ).metrics,
    ).toEqual([]);
    expect(
      mapPersonalHealth(
        'bodyBattery',
        [{ date, charged: 0, drained: 0, bodyBatteryValuesArray: [] }],
        date,
      ).metrics,
    ).toEqual([]);
    expect(
      mapPersonalHealth(
        'bodyBattery',
        [{ date, charged: 0, drained: 40 }],
        date,
      ).metrics,
    ).toContainEqual({ type: MetricType.BODY_BATTERY_CHARGED, value: 0 });
  });
  it('maps nested daily V2 topics using the existing metric types and units', () => {
    const mapped = mapPersonalHealth(
      'daily',
      {
        data: [
          {
            calendarDate: date,
            includesWellnessData: true,
            movement: {
              steps: { value: 9000, distanceInMeters: 7123 },
              floorsAscended: { value: 0 },
            },
            calories: {
              burnedResting: 1600,
              burnedActive: 800,
              burnedTotal: 2400,
            },
            heartRate: { minValue: 45, maxValue: 160, restingValue: 48 },
            intensityMinutes: { moderate: 30, vigorous: 10 },
            stress: {
              avgLevel: 25,
              maxLevel: 70,
              restDurationInMillis: 3600000,
              highStressDurationInMillis: 900000,
            },
            bodyBattery: { chargedValue: 60, drainedValue: 45 },
            respiration: { avgValue: 14.5 },
            pulseOx: { avgValue: 97, minValue: 90 },
          },
        ],
      },
      date,
    );
    expect(mapped.invalid).toBe(false);
    expect(mapped.metrics).toEqual(
      expect.arrayContaining([
        { type: MetricType.DAILY_STEPS, value: 9000 },
        { type: MetricType.DAILY_DISTANCE, value: 7.12 },
        { type: MetricType.DAILY_FLOORS, value: 0 },
        { type: MetricType.DAILY_CALORIES, value: 2400 },
        { type: MetricType.HR_MAX_DAILY, value: 160 },
        { type: MetricType.HR_REST, value: 48 },
        { type: MetricType.DAILY_MODERATE_MINUTES, value: 30 },
        { type: MetricType.STRESS_REST_DURATION, value: 60 },
        { type: MetricType.STRESS_HIGH_DURATION, value: 15 },
        { type: MetricType.BODY_BATTERY_CHARGED, value: 60 },
        { type: MetricType.RESPIRATION_RATE_AVG, value: 14.5 },
        { type: MetricType.PULSE_OX_AVG, value: 97 },
      ]),
    );
    expect(
      mapped.metrics.some((metric) => metric.type === MetricType.HR_MAX),
    ).toBe(false);
  });
  it('preserves absence and ignores sentinel values and explicitly empty daily records', () => {
    expect(mapPersonalHealth('daily', { data: [] }, date).metrics).toEqual([]);
    expect(mapPersonalHealth('daily', { data: null }, date)).toEqual({
      metrics: [],
      invalid: false,
    });
    expect(
      mapPersonalHealth(
        'daily',
        {
          data: [
            {
              calendarDate: date,
              includesWellnessData: false,
              includesActivityData: false,
              movement: { steps: { value: 0 } },
            },
          ],
        },
        date,
      ).metrics,
    ).toEqual([]);
    expect(
      mapPersonalHealth(
        'daily',
        {
          data: [
            {
              calendarDate: date,
              stress: { avgLevel: -1 },
              heartRate: { minValue: 0 },
              pulseOx: { avgValue: 0 },
            },
          ],
        },
        date,
      ).metrics,
    ).toEqual([]);
  });
  it('maps sleep respiration, oxygen and naps when the flat response provides them', () => {
    expect(
      mapPersonalHealth(
        'sleep',
        {
          calendarDate: date,
          sleepTimeSeconds: 24600,
          napTimeSeconds: 1800,
          averageSpO2Value: 97,
          averageRespirationValue: 14.5,
        },
        date,
      ).metrics,
    ).toEqual(
      expect.arrayContaining([
        { type: MetricType.SLEEP_DURATION, value: 24600 / 3600 },
        { type: MetricType.NAP_DURATION, value: 0.5 },
        { type: MetricType.SLEEP_SPO2_AVG, value: 97 },
        { type: MetricType.SLEEP_RESPIRATION_AVG, value: 14.5 },
      ]),
    );
  });
  it('maps resting HR, not the daily maximum, and only positive HRV', () => {
    expect(
      mapPersonalHealth(
        'heartRate',
        { calendarDate: date, restingHeartRate: 58, maxHeartRate: 160 },
        date,
      ).metrics,
    ).toEqual([{ type: MetricType.HR_REST, value: 58 }]);
    expect(
      mapPersonalHealth(
        'hrv',
        {
          hrvSummary: {
            calendarDate: date,
            lastNightAvg: 40,
            lastNight5MinHigh: 0,
          },
        },
        date,
      ).metrics,
    ).toEqual([{ type: MetricType.HRV_LAST_NIGHT_AVG, value: 40 }]);
  });
  it.each([
    [
      'sleep',
      { dailySleepDTO: { calendarDate: '2026-12-04', sleepTimeSeconds: 3600 } },
    ],
    ['heartRate', { restingHeartRate: '58' }],
    ['hrv', { hrvSummary: { lastNightAvg: -1 } }],
    ['sleep', []],
    ['bodyBattery', [{ date: '2026-12-04', charged: 40 }]],
    ['bodyBattery', { charged: 40 }],
    [
      'daily',
      {
        data: [
          { calendarDate: '2026-12-04', movement: { steps: { value: 100 } } },
        ],
      },
    ],
    [
      'daily',
      { data: [{ calendarDate: date, movement: { steps: { value: '100' } } }] },
    ],
    ['sleep', { calendarDate: '2026-12-04', sleepTimeSeconds: 3600 }],
    ['sleep', { calendarDate: date, sleepTimeSeconds: '3600' }],
    ['heartRate', '<html>unavailable</html>'],
    ['maxmet', '<html>unavailable</html>'],
    ['weight', '<html>unavailable</html>'],
    ['fitnessAge', '<html>unavailable</html>'],
  ] as const)('rejects unreadable or misdated %s data', (dataset, payload) => {
    expect(mapPersonalHealth(dataset, payload, date)).toEqual({
      metrics: [],
      invalid: true,
    });
  });
  it('maps generic and cycling VO2max from the same maxmet entry', () => {
    const result = mapPersonalHealth(
      'maxmet',
      [
        {
          generic: { calendarDate: date, vo2MaxValue: 58 },
          cycling: { calendarDate: date, vo2MaxValue: 59 },
        },
      ],
      date,
    );
    expect(result.invalid).toBe(false);
    expect(result.metrics).toHaveLength(2);
    expect(result.metrics).toContainEqual({
      type: MetricType.VO2MAX,
      value: 58,
    });
    expect(result.metrics).toContainEqual({
      type: MetricType.VO2MAX_CYCLING,
      value: 59,
    });
  });
  it('keeps the generic VO2max and skips a cycling reading stamped on another day', () => {
    const result = mapPersonalHealth(
      'maxmet',
      [
        {
          generic: { calendarDate: date, vo2MaxValue: 58 },
          cycling: { calendarDate: '2026-12-04', vo2MaxValue: 59 },
        },
      ],
      date,
    );
    expect(result.invalid).toBe(false);
    expect(result.metrics).toEqual([{ type: MetricType.VO2MAX, value: 58 }]);
  });
  it('treats a maxmet day without a fresh estimate as missing, not invalid', () => {
    expect(mapPersonalHealth('maxmet', [], date)).toEqual({
      metrics: [],
      invalid: false,
    });
  });
  it('ignores non-positive VO2max readings instead of storing them', () => {
    expect(
      mapPersonalHealth(
        'maxmet',
        [{ generic: { calendarDate: date, vo2MaxValue: 0 } }],
        date,
      ),
    ).toEqual({ metrics: [], invalid: false });
    expect(
      mapPersonalHealth(
        'maxmet',
        [{ cycling: { calendarDate: date, vo2MaxValue: -1 } }],
        date,
      ),
    ).toEqual({ metrics: [], invalid: false });
  });
  it('maps weight and BMI from one weigh-in, ignoring body composition', () => {
    const result = mapPersonalHealth(
      'weight',
      [
        {
          calendarDate: date,
          weight: 62800,
          bmi: 21.48,
          bodyFat: 18.2,
          bodyWater: 55.1,
        },
      ],
      date,
    );
    expect(result.invalid).toBe(false);
    // Body-composition is intentionally NOT mapped: it is null in every real
    // response we have, and nothing unproven ships (two lines to re-add).
    expect(result.metrics).toEqual([
      { type: MetricType.WEIGHT, value: 62.8 },
      { type: MetricType.BMI, value: 21.48 },
    ]);
  });
  it('skips a weigh-in stamped on another calendar day', () => {
    const result = mapPersonalHealth(
      'weight',
      [{ calendarDate: '2026-12-04', weight: 62800, bmi: 21.48 }],
      date,
    );
    expect(result.invalid).toBe(false);
    expect(result.metrics).toEqual([]);
  });
  it('maps fitness age in years rounded to one decimal, ignoring the other fields', () => {
    const result = mapPersonalHealth(
      'fitnessAge',
      {
        chronologicalAge: 40,
        fitnessAge: 36.27,
        previousFitnessAge: 36.5,
        components: { rhr: { value: 54 }, bmi: { value: 22.5 } },
        lastUpdated: `${date}T00:00:00.0`,
      },
      date,
    );
    expect(result.invalid).toBe(false);
    // Only fitnessAge is mapped: chronologicalAge/previousFitnessAge/components
    // are demographic, prior, or Garmin-internal inputs.
    expect(result.metrics).toEqual([
      { type: MetricType.FITNESS_AGE, value: 36.3 },
    ]);
  });
  it('skips a fitness age stamped on another calendar day', () => {
    const result = mapPersonalHealth(
      'fitnessAge',
      { fitnessAge: 36.27, lastUpdated: '2026-12-04T00:00:00.0' },
      date,
    );
    expect(result.invalid).toBe(false);
    expect(result.metrics).toEqual([]);
  });
  it('treats a weight day without a weigh-in as missing, not invalid', () => {
    expect(mapPersonalHealth('weight', [], date)).toEqual({
      metrics: [],
      invalid: false,
    });
  });
  it('ignores non-positive weight and skips absent composition fields', () => {
    // The > 0 guard rejects zero and negative gram values alike.
    for (const grams of [0, -5000]) {
      expect(
        mapPersonalHealth(
          'weight',
          [{ calendarDate: date, weight: grams }],
          date,
        ),
      ).toEqual({ metrics: [], invalid: false });
    }
    expect(
      mapPersonalHealth(
        'weight',
        [
          {
            calendarDate: date,
            weight: 62800,
            bmi: null,
            bodyFat: null,
            bodyWater: null,
          },
        ],
        date,
      ).metrics,
    ).toEqual([{ type: MetricType.WEIGHT, value: 62.8 }]);
  });
  it('keeps the most recent weigh-in by timestamp when Garmin returns several for one day', () => {
    // Garmin returns newest-first with a per-entry timestampGMT; the mapper must
    // keep the greatest timestamp, not the last array position.
    const result = mapPersonalHealth(
      'weight',
      [
        {
          calendarDate: date,
          weight: 63200,
          bmi: 21.6,
          timestampGMT: 1797591060176,
        },
        {
          calendarDate: date,
          weight: 62800,
          bmi: 21.48,
          timestampGMT: 1797573060176,
        },
      ],
      date,
    );
    expect(result.invalid).toBe(false);
    expect(result.metrics).toEqual([
      { type: MetricType.WEIGHT, value: 63.2 },
      { type: MetricType.BMI, value: 21.6 },
    ]);
  });
  it('picks the greatest timestamp regardless of array order (Garmin does not guarantee order)', () => {
    const result = mapPersonalHealth(
      'weight',
      [
        { calendarDate: date, weight: 62800, bmi: 21.48, timestampGMT: 1000 },
        { calendarDate: date, weight: 64000, bmi: 21.9, timestampGMT: 3000 },
        { calendarDate: date, weight: 63200, bmi: 21.6, timestampGMT: 2000 },
      ],
      date,
    );
    expect(result.invalid).toBe(false);
    // The middle entry carries the greatest timestampGMT, so it wins over first/last.
    expect(result.metrics).toEqual([
      { type: MetricType.WEIGHT, value: 64 },
      { type: MetricType.BMI, value: 21.9 },
    ]);
  });
  it('never maps body-composition even when entries carry implausible values', () => {
    const result = mapPersonalHealth(
      'weight',
      [
        {
          calendarDate: date,
          weight: 62800,
          bmi: 21.48,
          bodyFat: 180,
          bodyWater: 550,
        },
      ],
      date,
    );
    expect(result.invalid).toBe(false);
    expect(result.metrics).toEqual([
      { type: MetricType.WEIGHT, value: 62.8 },
      { type: MetricType.BMI, value: 21.48 },
    ]);
  });
  it('treats an absent or zero fitness age as missing, not invalid', () => {
    expect(
      mapPersonalHealth(
        'fitnessAge',
        { lastUpdated: `${date}T00:00:00.0` },
        date,
      ),
    ).toEqual({ metrics: [], invalid: false });
    for (const fitnessAge of [0, null, undefined]) {
      expect(
        mapPersonalHealth(
          'fitnessAge',
          { fitnessAge, lastUpdated: `${date}T00:00:00.0` },
          date,
        ),
      ).toEqual({ metrics: [], invalid: false });
    }
  });
  it('maps a fitness age even when Garmin omits lastUpdated (no day to guard on)', () => {
    // Lenient guard: a timestamp-less response still imports rather than being
    // silently dropped (updatedDay=null => sameDay(null) => no guard).
    const result = mapPersonalHealth('fitnessAge', { fitnessAge: 36.27 }, date);
    expect(result.invalid).toBe(false);
    expect(result.metrics).toEqual([
      { type: MetricType.FITNESS_AGE, value: 36.3 },
    ]);
  });
  it('rejects a negative fitness age as unreadable, consistent with other datasets', () => {
    // The shared `number` schema is .nonnegative(), so a negative value fails
    // safeParse and is a hard invalid. Garmin never returns one; defensive.
    expect(
      mapPersonalHealth(
        'fitnessAge',
        { fitnessAge: -1, lastUpdated: `${date}T00:00:00.0` },
        date,
      ),
    ).toEqual({ metrics: [], invalid: true });
  });
});
