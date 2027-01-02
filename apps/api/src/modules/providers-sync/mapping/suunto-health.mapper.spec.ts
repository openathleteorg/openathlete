import { MetricType } from '@openathlete/database';

import { buildSleepNight } from '../../core/helpers/sleep-night';
import {
  mapSuuntoActivitySamples,
  mapSuuntoDailyStatistics,
  mapSuuntoNights,
  mapSuuntoRecovery,
  mapSuuntoSleep,
  suuntoLocalDay,
} from './suunto-health.mapper';

const valuesOf = (
  metrics: { type: MetricType; date: Date; value: number }[],
  type: MetricType,
) =>
  Object.fromEntries(
    metrics
      .filter((metric) => metric.type === type)
      .map((metric) => [metric.date.toISOString().slice(0, 10), metric.value]),
  );

describe('suuntoLocalDay', () => {
  it('keeps the local date of a timestamp written with its offset', () => {
    expect(suuntoLocalDay('2024-12-10T00:50:00.000+02:00')).toBe('2024-12-10');
  });
});

describe('mapSuuntoDailyStatistics', () => {
  it('saves no steps for a day without data, rather than zero', () => {
    const metrics = mapSuuntoDailyStatistics([
      {
        Name: 'stepcount',
        Aggregation: 'sum',
        Sources: [
          {
            Name: 'watch',
            Samples: [
              { TimeISO8601: '2026-10-26T00:00:00.000+01:00', Value: null },
              { TimeISO8601: '2026-10-27T00:00:00.000+01:00', Value: '4617' },
            ],
          },
        ],
      },
      {
        Name: 'energyconsumption',
        Aggregation: 'sum',
        Sources: [
          {
            Name: 'watch',
            Samples: [
              { TimeISO8601: '2026-10-27T00:00:00.000+01:00', Value: 8368000 },
            ],
          },
        ],
      },
    ]);

    expect(valuesOf(metrics, MetricType.DAILY_STEPS)).toEqual({
      '2026-10-27': 4617,
    });
    expect(valuesOf(metrics, MetricType.DAILY_CALORIES)).toEqual({
      '2026-10-27': 2000,
    });
  });
});

describe('mapSuuntoActivitySamples', () => {
  it('leaves out the day the request starts in, which is incomplete', () => {
    const metrics = mapSuuntoActivitySamples(
      [
        {
          timestamp: '2026-10-26T18:00:00.000+01:00',
          entryData: { HR: 120 },
        },
        {
          timestamp: '2026-10-27T08:00:00.000+01:00',
          entryData: { HR: 60, HRExt: { Min: 48, Max: 70 }, SpO2: 0.97 },
        },
        {
          timestamp: '2026-10-27T08:10:00.000+01:00',
          entryData: { HR: 80, HRExt: { Min: 75, Max: 95 }, SpO2: 0.95 },
        },
      ],
      Date.parse('2026-10-26T17:00:00.000Z'),
    );

    expect(valuesOf(metrics, MetricType.HR_AVG_DAILY)).toEqual({
      '2026-10-27': 70,
    });
    expect(valuesOf(metrics, MetricType.HR_MIN_DAILY)).toEqual({
      '2026-10-27': 48,
    });
    expect(valuesOf(metrics, MetricType.HR_MAX_DAILY)).toEqual({
      '2026-10-27': 95,
    });
    expect(valuesOf(metrics, MetricType.PULSE_OX_AVG)).toEqual({
      '2026-10-27': 96,
    });
    expect(metrics.some((m) => m.type === MetricType.DAILY_STEPS)).toBe(false);
  });

  it('keeps the next day when the first day of the request has no data', () => {
    const metrics = mapSuuntoActivitySamples(
      [{ timestamp: '2026-10-27T08:00:00.000+01:00', entryData: { HR: 60 } }],
      Date.parse('2026-10-26T10:00:00.000Z'),
    );

    expect(valuesOf(metrics, MetricType.HR_AVG_DAILY)).toEqual({
      '2026-10-27': 60,
    });
  });
});

describe('mapSuuntoSleep', () => {
  it('files a night without its wake-up time on the day it ends', () => {
    // Two nights of a Suunto 9 Baro, which sends no BedtimeEnd: the second
    // starts at 22:08 on the 28th and belongs to the 29th, when it ends
    const night = (start: string, seconds: number) => ({
      timestamp: start,
      entryData: {
        Duration: seconds,
        DeepSleepDuration: 7200,
        IsNap: false,
      },
    });
    const metrics = mapSuuntoSleep([
      night('2026-11-28T01:36:00.000+01:00', 19440),
      night('2026-11-28T22:08:00.000+01:00', 36120),
    ]);

    expect(valuesOf(metrics, MetricType.SLEEP_DURATION)).toEqual({
      '2026-11-28': 5.4,
      '2026-11-29': 10.03,
    });
  });

  it('dates the night by its wake-up day and keeps naps apart', () => {
    const metrics = mapSuuntoSleep([
      {
        timestamp: '2026-10-26T23:29:00.000+01:00',
        entryData: {
          DeepSleepDuration: 3600,
          LightSleepDuration: 18000,
          REMSleepDuration: 5400,
          Duration: 30600,
          SleepOnsetLatencyDuration: 1200,
          WakeAfterSleepOnsetDuration: 600,
          SleepQualityScore: 81,
          AvgHRV: 50,
          AvgHRVSampleCount: 100,
          IsNap: false,
          BedtimeStart: '2026-10-26T23:29:00.000+01:00',
          BedtimeEnd: '2026-10-27T07:59:00.000+01:00',
        },
      },
      {
        timestamp: '2026-10-27T14:00:00.000+01:00',
        entryData: {
          Duration: 1800,
          LightSleepDuration: 1800,
          SleepQualityScore: 40,
          IsNap: true,
          BedtimeEnd: '2026-10-27T14:30:00.000+01:00',
        },
      },
    ]);

    expect(valuesOf(metrics, MetricType.SLEEP_DURATION)).toEqual({
      '2026-10-27': 7.5,
    });
    expect(valuesOf(metrics, MetricType.SLEEP_AWAKE_DURATION)).toEqual({
      '2026-10-27': 0.5,
    });
    expect(valuesOf(metrics, MetricType.SLEEP_SCORE)).toEqual({
      '2026-10-27': 81,
    });
    expect(valuesOf(metrics, MetricType.NAP_DURATION)).toEqual({
      '2026-10-27': 0.5,
    });
    expect(valuesOf(metrics, MetricType.HRV_LAST_NIGHT_AVG)).toEqual({
      '2026-10-27': 50,
    });
    // Sleep heart rate is not the day's heart rate
    expect(metrics.some((m) => m.type === MetricType.HR_AVG_DAILY)).toBe(false);
  });

  it('adds up a night split into several segments', () => {
    const segment = (start: string, end: string, deep: number) => ({
      timestamp: start,
      entryData: {
        DeepSleepDuration: deep,
        LightSleepDuration: 7200,
        REMSleepDuration: 0,
        Duration: deep + 7200,
        IsNap: false,
        BedtimeEnd: end,
      },
    });
    const metrics = mapSuuntoSleep([
      segment(
        '2026-10-26T23:00:00.000+01:00',
        '2026-10-27T02:00:00.000+01:00',
        3600,
      ),
      segment(
        '2026-10-27T03:00:00.000+01:00',
        '2026-10-27T07:00:00.000+01:00',
        7200,
      ),
    ]);

    expect(valuesOf(metrics, MetricType.SLEEP_DURATION)).toEqual({
      '2026-10-27': 7,
    });
  });

  it("takes the night's lowest heart rate as the resting HR", () => {
    const night = (start: string, end: string, hrMin: number, nap = false) => ({
      timestamp: start,
      entryData: {
        Duration: 10800,
        HRAvg: hrMin + 10,
        HRMin: hrMin,
        IsNap: nap,
        BedtimeEnd: end,
      },
    });
    const metrics = mapSuuntoSleep([
      // A night in two segments: the lower minimum counts
      night(
        '2026-11-16T22:30:00.000+01:00',
        '2026-11-17T01:30:00.000+01:00',
        52,
      ),
      night(
        '2026-11-17T02:00:00.000+01:00',
        '2026-11-17T06:30:00.000+01:00',
        49,
      ),
      // A nap rests less than a night, and never sets the resting HR
      night(
        '2026-11-17T13:00:00.000+01:00',
        '2026-11-17T13:30:00.000+01:00',
        45,
        true,
      ),
      // A watch that measured no heart rate sends 0
      night(
        '2026-11-17T22:30:00.000+01:00',
        '2026-11-18T06:30:00.000+01:00',
        0,
      ),
    ]);

    expect(valuesOf(metrics, MetricType.HR_REST)).toEqual({
      '2026-11-17': 49,
    });
  });

  it('counts once a night that Suunto sends several times', () => {
    // A 6:47 night, sent again at each sync of the watch
    const night = {
      timestamp: '2026-11-25T23:10:00.000+01:00',
      entryData: {
        DeepSleepDuration: 5400,
        LightSleepDuration: 14400,
        REMSleepDuration: 4620,
        Duration: 25200,
        WakeAfterSleepOnsetDuration: 780,
        SleepQualityScore: 78,
        SleepId: 1795644600,
        IsNap: false,
        BedtimeStart: '2026-11-25T23:10:00.000+01:00',
        BedtimeEnd: '2026-11-26T06:10:00.000+01:00',
      },
    };
    const metrics = mapSuuntoSleep([
      night,
      { ...night },
      // Without an id: the same time in bed
      { ...night, entryData: { ...night.entryData, SleepId: undefined } },
      // An earlier, shorter version of the same night
      {
        timestamp: night.timestamp,
        entryData: {
          ...night.entryData,
          SleepId: 1795644601,
          LightSleepDuration: 7200,
          Duration: 14400,
          BedtimeEnd: '2026-11-26T03:10:00.000+01:00',
        },
      },
    ]);

    expect(valuesOf(metrics, MetricType.SLEEP_DURATION)).toEqual({
      '2026-11-26': 6.78,
    });
    expect(valuesOf(metrics, MetricType.SLEEP_DEEP_DURATION)).toEqual({
      '2026-11-26': 1.5,
    });
    expect(valuesOf(metrics, MetricType.SLEEP_LIGHT_DURATION)).toEqual({
      '2026-11-26': 4,
    });
    expect(valuesOf(metrics, MetricType.SLEEP_REM_DURATION)).toEqual({
      '2026-11-26': 1.28,
    });
  });

  it('counts the whole night when the watch sends only deep sleep', () => {
    // A Suunto 9 Baro night: 7:24 asleep, of which 2:26 deep, no other stage
    const metrics = mapSuuntoSleep([
      {
        timestamp: '2026-11-02T21:53:00.000+01:00',
        entryData: {
          DeepSleepDuration: 8760,
          Duration: 26640,
          WakeAfterSleepOnsetDuration: 0,
          SleepQualityScore: 70,
          IsNap: false,
          BedtimeStart: '2026-11-02T21:53:00.000+01:00',
          BedtimeEnd: '2026-11-03T05:17:00.000+01:00',
        },
      },
    ]);

    expect(valuesOf(metrics, MetricType.SLEEP_DURATION)).toEqual({
      '2026-11-03': 7.4,
    });
    expect(valuesOf(metrics, MetricType.SLEEP_DEEP_DURATION)).toEqual({
      '2026-11-03': 2.43,
    });
    expect(
      metrics.some((m) => m.type === MetricType.SLEEP_LIGHT_DURATION),
    ).toBe(false);
  });
});

describe('mapSuuntoNights', () => {
  const HOUR = 3_600_000;
  const iso = (time: number) =>
    new Date(time + HOUR).toISOString().replace('Z', '+01:00');
  const bedtime = Date.parse('2027-01-01T22:22:00.000+01:00');
  const from = bedtime - 24 * HOUR;

  const sleep = (start: number, hours: number, data = {}) => ({
    timestamp: iso(start),
    entryData: {
      SleepId: start,
      BedtimeStart: iso(start),
      BedtimeEnd: iso(start + hours * HOUR),
      Duration: hours * 3600,
      DeepSleepDuration: 3900,
      LightSleepDuration: 15000,
      REMSleepDuration: 4980,
      SleepOnsetLatencyDuration: 900,
      WakeAfterSleepOnsetDuration: 420,
      SleepQualityScore: 85,
      IsNap: false,
      ...data,
    },
  });
  /** One value every ten minutes, from an hour before bedtime */
  const samples = Array.from({ length: 80 }, (_, index) => ({
    timestamp: iso(bedtime - HOUR + index * 600_000),
    entryData: { HR: index === 30 ? 48 : 60 },
  }));

  it('draws the heart rate of the night, with the stage totals beside it', () => {
    const [night, ...others] = mapSuuntoNights(
      [sleep(bedtime, 8)],
      samples,
      from,
    );

    expect(others).toEqual([]);
    expect(night).toMatchObject({
      day: '2027-01-02',
      startAt: new Date(bedtime),
      endAt: new Date(bedtime + 8 * HOUR),
      utcOffsetMinutes: 60,
      summary: {
        deepSeconds: 3900,
        lightSeconds: 15000,
        remSeconds: 4980,
        awakeSeconds: 1320,
        spo2Avg: null,
        score: 85,
      },
    });
    const series = buildSleepNight(night);
    expect(series.heartRate).toHaveLength(48);
    expect(series.hrMin).toBe(48);
    expect(series.hrMinAt).toEqual(new Date(bedtime + 4 * HOUR));
    expect(series.hrCoverage).toBe(8 * 3600);
    expect(series.stages).toBeNull();
  });

  it('keeps the last version of a night sent again after each sync', () => {
    const nights = mapSuuntoNights(
      [
        sleep(bedtime, 7, { SleepId: 1, SleepQualityScore: 82 }),
        sleep(bedtime, 10, { SleepId: 1 }),
        sleep(bedtime, 10, { SleepId: 1 }),
      ],
      samples,
      from,
    );

    expect(nights).toHaveLength(1);
    expect(nights[0].endAt).toEqual(new Date(bedtime + 10 * HOUR));
    expect(nights[0].summary?.score).toBe(85);
  });

  it('joins the segments of a night and leaves naps out', () => {
    const nights = mapSuuntoNights(
      [
        sleep(bedtime, 3),
        sleep(bedtime + 4 * HOUR, 4),
        sleep(bedtime + 15 * HOUR, 1, { IsNap: true }),
      ],
      samples,
      from,
    );

    expect(nights).toHaveLength(1);
    expect(nights[0].startAt).toEqual(new Date(bedtime));
    expect(nights[0].endAt).toEqual(new Date(bedtime + 8 * HOUR));
    expect(nights[0].summary?.deepSeconds).toBe(7800);
  });

  it('leaves out a night the request cuts, whose curve would be partial', () => {
    expect(
      mapSuuntoNights([sleep(bedtime, 8)], samples, bedtime + HOUR),
    ).toEqual([]);
  });
});

describe('mapSuuntoRecovery', () => {
  it('turns the day resources into energy charged and drained', () => {
    const metrics = mapSuuntoRecovery([
      {
        timestamp: '2026-10-27T01:00:00.000+01:00',
        entryData: { Balance: 0.4 },
      },
      {
        timestamp: '2026-10-27T07:00:00.000+01:00',
        entryData: { Balance: 0.9 },
      },
      {
        timestamp: '2026-10-27T20:00:00.000+01:00',
        entryData: { Balance: 0.3 },
      },
    ]);

    expect(valuesOf(metrics, MetricType.BODY_BATTERY_CHARGED)).toEqual({
      '2026-10-27': 50,
    });
    expect(valuesOf(metrics, MetricType.BODY_BATTERY_DRAINED)).toEqual({
      '2026-10-27': 60,
    });
  });
});
