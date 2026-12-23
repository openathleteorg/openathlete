import { MetricType } from '@openathlete/database';

import {
  aggregateGarminPartials,
  garminDailyHeartRate,
  garminNightHrv,
  garminNightWindow,
  garminPulseOxPartials,
  garminRespirationPartials,
  mapGarminBodyComps,
  mapGarminDailies,
  mapGarminSleeps,
} from './garmin-health.mapper';

const valueOf = (
  metrics: { type: MetricType; value: number }[],
  type: MetricType,
) => metrics.find((metric) => metric.type === type)?.value;

describe('mapGarminDailies', () => {
  it('averages the day from its heart rate samples, not the 7-day average', () => {
    const metrics = mapGarminDailies([
      {
        summaryId: 'd1',
        calendarDate: '2026-10-27',
        averageHeartRateInBeatsPerMinute: 64,
        timeOffsetHeartRateSamples: { '15': 70, '30': 80, '45': 90 },
        restingHeartRateInBeatsPerMinute: 48,
      },
    ]);

    expect(valueOf(metrics, MetricType.HR_AVG_DAILY)).toBe(80);
    expect(valueOf(metrics, MetricType.HR_REST)).toBe(48);
    expect(metrics[0].date.toISOString()).toBe('2026-10-27T00:00:00.000Z');
  });

  it('skips the negative stress levels Garmin uses for missing data', () => {
    const metrics = mapGarminDailies([
      {
        summaryId: 'd1',
        calendarDate: '2026-10-27',
        averageStressLevel: -1,
        maxStressLevel: 87,
      },
    ]);

    expect(valueOf(metrics, MetricType.STRESS_AVERAGE)).toBeUndefined();
    expect(valueOf(metrics, MetricType.STRESS_MAX)).toBe(87);
  });

  it('only sums the calories Garmin sent', () => {
    expect(
      valueOf(
        mapGarminDailies([{ summaryId: 'd1', calendarDate: '2026-10-27' }]),
        MetricType.DAILY_CALORIES,
      ),
    ).toBeUndefined();
  });
});

describe('mapGarminSleeps', () => {
  it('converts sleep durations to hours on the calendar date', () => {
    const metrics = mapGarminSleeps([
      {
        summaryId: 's1',
        calendarDate: '2026-10-27',
        durationInSeconds: 27000,
        overallSleepScore: { value: 81 },
      },
    ]);

    expect(valueOf(metrics, MetricType.SLEEP_DURATION)).toBe(7.5);
    expect(valueOf(metrics, MetricType.SLEEP_SCORE)).toBe(81);
  });
});

describe('off-wrist sleep', () => {
  it('keeps the sleep window but not the zero stages', () => {
    const metrics = mapGarminSleeps([
      {
        summaryId: 's1',
        calendarDate: '2026-10-27',
        validation: 'OFF_WRIST',
        durationInSeconds: 28260,
        deepSleepDurationInSeconds: 0,
        lightSleepDurationInSeconds: 0,
      },
    ]);

    expect(metrics.map((metric) => metric.type)).toEqual([
      MetricType.SLEEP_DURATION,
    ]);
  });
});

describe('mapGarminBodyComps', () => {
  it('ends with the latest weigh-in of the day', () => {
    const metrics = mapGarminBodyComps([
      {
        summaryId: 'b2',
        measurementTimeInSeconds: 1_793_050_000,
        weightInGrams: 70100,
      },
      {
        summaryId: 'b1',
        measurementTimeInSeconds: 1_793_000_000,
        weightInGrams: 71000,
      },
    ]).filter((metric) => metric.type === MetricType.WEIGHT);

    // Upserted in order: the last record is the one kept
    expect(metrics.at(-1)?.value).toBe(70.1);
  });
});

describe('daily partials', () => {
  it('averages the whole day, with an updated epoch replacing its first version', () => {
    const first = garminRespirationPartials([
      {
        summaryId: 'r1',
        startTimeInSeconds: 1_793_000_000,
        startTimeOffsetInSeconds: 3600,
        timeOffsetEpochToBreaths: { '0': 10, '60': 10 },
      },
    ]);
    const update = garminRespirationPartials([
      {
        summaryId: 'r1b',
        startTimeInSeconds: 1_793_000_000,
        startTimeOffsetInSeconds: 3600,
        timeOffsetEpochToBreaths: { '0': 14, '60': 14, '120': 14 },
      },
      {
        summaryId: 'r2',
        startTimeInSeconds: 1_793_000_900,
        startTimeOffsetInSeconds: 3600,
        timeOffsetEpochToBreaths: { '0': 20 },
      },
    ]);

    // Stored by key, as in Redis: the update overwrites the first epoch
    const byKey = new Map([...first, ...update].map((p) => [p.key, p]));
    const metric = aggregateGarminPartials(
      MetricType.RESPIRATION_RATE_AVG,
      first[0].day,
      [...byKey.values()],
    );

    expect(byKey.size).toBe(2);
    expect(metric?.value).toBe(15.5);
  });

  it('keeps the lowest pulse ox reading of the day', () => {
    const partials = garminPulseOxPartials([
      {
        summaryId: 'p1',
        calendarDate: '2026-10-27',
        startTimeInSeconds: 1_793_000_000,
        timeOffsetSpo2Values: { '0': 97, '60': 91 },
      },
      {
        summaryId: 'p1-spo2OnDemand',
        calendarDate: '2026-10-27',
        startTimeInSeconds: 1_793_050_000,
        timeOffsetSpo2Values: { '0': 95 },
        onDemand: true,
      },
    ]);
    const min = partials.filter((p) => p.type === MetricType.PULSE_OX_MIN);
    const avg = partials.filter((p) => p.type === MetricType.PULSE_OX_AVG);

    expect(
      aggregateGarminPartials(MetricType.PULSE_OX_MIN, '2026-10-27', min)
        ?.value,
    ).toBe(91);
    expect(
      aggregateGarminPartials(MetricType.PULSE_OX_AVG, '2026-10-27', avg)
        ?.value,
    ).toBe(94.33);
  });
});

describe('Garmin sleep nights', () => {
  // 23:34 to 04:17 in Rome (UTC+1), as Garmin's sleeps send it
  const start = Date.UTC(2026, 11, 17, 22, 34) / 1000;
  const sleep = {
    summaryId: 'x-sleep',
    calendarDate: '2026-12-18',
    startTimeInSeconds: start,
    startTimeOffsetInSeconds: 3600,
    // Asleep only: 4 h 43 min minus 8 min awake
    durationInSeconds: 4 * 3600 + 35 * 60,
    awakeDurationInSeconds: 8 * 60,
    validation: 'ENHANCED_FINAL',
    sleepLevelsMap: {
      light: [{ startTimeInSeconds: start, endTimeInSeconds: start + 1200 }],
      deep: [
        { startTimeInSeconds: start + 1200, endTimeInSeconds: start + 7200 },
      ],
      rem: [
        { startTimeInSeconds: start + 7200, endTimeInSeconds: start + 16500 },
      ],
      awake: [
        { startTimeInSeconds: start + 16500, endTimeInSeconds: start + 16980 },
      ],
      unknownLevel: [
        { startTimeInSeconds: start, endTimeInSeconds: start + 60 },
      ],
    },
  };

  it('reads the window, the stages and the day of waking up', () => {
    const night = garminNightWindow(sleep);
    expect(night).toEqual({
      day: '2026-12-18',
      startAt: new Date('2026-12-17T22:34:00Z'),
      endAt: new Date('2026-12-18T03:17:00Z'),
      utcOffsetMinutes: 60,
      stages: expect.arrayContaining([
        [start + 1200, start + 7200, 'DEEP'],
        [start + 7200, start + 16500, 'REM'],
      ]),
    });
    expect(night?.stages).toHaveLength(4);
  });

  it('ends the night with its stages when they reach further', () => {
    const night = garminNightWindow({
      ...sleep,
      awakeDurationInSeconds: undefined,
    });
    expect(night?.endAt).toEqual(new Date((start + 16980) * 1000));
  });

  it('keeps the window alone off wrist, or without stages', () => {
    expect(
      garminNightWindow({ ...sleep, validation: 'OFF_WRIST' })?.stages,
    ).toBeNull();
    expect(
      garminNightWindow({ ...sleep, sleepLevelsMap: undefined })?.stages,
    ).toBeNull();
  });

  it('gives a night without calendar date to the local day it ends', () => {
    expect(garminNightWindow({ ...sleep, calendarDate: '' })?.day).toBe(
      '2026-12-18',
    );
  });

  it('skips a sleep without start time', () => {
    expect(
      garminNightWindow({ ...sleep, startTimeInSeconds: undefined }),
    ).toBeNull();
  });

  it("reads the day's heart rate, one value a minute", () => {
    const midnight = Date.UTC(2026, 11, 17, 23) / 1000;
    expect(
      garminDailyHeartRate({
        summaryId: 'x-daily',
        calendarDate: '2026-12-18',
        startTimeInSeconds: midnight,
        startTimeOffsetInSeconds: 3600,
        timeOffsetHeartRateSamples: { '0': 52, '15': 54, '60': 50, '3255': 0 },
      }),
    ).toEqual({
      day: '2026-12-18',
      samples: [
        [midnight, 53],
        [midnight + 60, 50],
      ],
    });
  });

  it("reads the night's HRV", () => {
    expect(
      garminNightHrv({
        summaryId: 'x-hrv',
        calendarDate: '2026-12-18',
        startTimeInSeconds: start,
        hrvValues: { '300': 32, '600': 41 },
      }),
    ).toEqual({
      day: '2026-12-18',
      samples: [
        [start + 300, 32],
        [start + 600, 41],
      ],
    });
  });
});
