import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildSleepNight } from '../../core/helpers/sleep-night';
import { buildPersonalNight } from './garmin-personal-night';

// Shapes from the anonymized recorded Personal API responses of 2026-12-19
// (identifiers and feedback strings replaced, long sample arrays truncated,
// as the daily mapper fixtures do); the edge cases below are synthetic.
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));

const recordedSleep = fixture('night-sleep.json');
const recordedHeartRate = fixture('night-heart-rate.json');
const recordedPreviousHeartRate = fixture('night-heart-rate-previous.json');
const recordedHrv = fixture('night-hrv.json');

const input = (overrides: Record<string, unknown> = {}) => ({
  day: '2026-12-19',
  sleep: recordedSleep,
  heartRate: recordedHeartRate,
  previousHeartRate: recordedPreviousHeartRate,
  hrv: recordedHrv,
  ...overrides,
});

describe('Garmin Personal sleep night', () => {
  it('builds the night of the anonymized recorded responses', () => {
    const night = buildPersonalNight(input());
    expect(night).not.toBeNull();
    // The recorded night: 22:51 EST to 08:31 EST, UTC-5
    expect(night?.startAt.toISOString()).toBe('2026-12-19T03:51:00.000Z');
    expect(night?.endAt.toISOString()).toBe('2026-12-19T13:31:00.000Z');
    expect(night?.utcOffsetMinutes).toBe(-300);
    expect(night?.summary).toEqual({
      deepSeconds: 1860,
      lightSeconds: 25140,
      remSeconds: 7140,
      awakeSeconds: 660,
      deepPercentage: 5,
      lightPercentage: 74,
      remPercentage: 21,
      spo2Avg: 96,
      spo2Min: 88,
      spo2Max: 100,
      respirationAvg: 12,
      respirationMin: 8,
      respirationMax: 16,
      score: 76,
    });
  });

  it('merges the evening and the morning heart-rate series', () => {
    // The probe truncated the recorded arrays; this evening pair is shaped
    // like the recorded series and sits inside the night window.
    const night = buildPersonalNight(
      input({
        previousHeartRate: {
          calendarDate: '2026-12-18',
          heartRateValues: [[1797653400000, 58]],
        },
      }),
    );
    expect(night?.heartRate).toEqual([
      [1797653400, 58],
      [1797656400, 66],
      [1797656520, 66],
    ]);
  });

  it('reads the timezone-less HRV stamps as GMT', () => {
    const night = buildPersonalNight(input());
    expect(night?.hrv).toEqual([
      [Date.UTC(2026, 11, 19, 3, 52, 12) / 1000, 27],
      [Date.UTC(2026, 11, 19, 3, 57, 12) / 1000, 31],
    ]);
  });

  it('flows through buildSleepNight into night offsets and derived values', () => {
    const night = buildPersonalNight(
      input({
        previousHeartRate: {
          calendarDate: '2026-12-18',
          heartRateValues: [[1797653400000, 58]],
        },
      }),
    );
    if (!night) throw new Error('the recorded night should build');
    const series = buildSleepNight({
      startAt: night.startAt,
      endAt: night.endAt,
      heartRate: night.heartRate,
      hrv: night.hrv,
    });
    // Offsets count from the bedtime; the previous day's recorded samples
    // fall before the night and drop out.
    expect(series.heartRate).toEqual([
      [1140, 58],
      [4140, 66],
      [4260, 66],
    ]);
    expect(series.hrv).toEqual([
      [72, 27],
      [372, 31],
    ]);
    expect(series.hrMin).toBe(58);
    // The minimum's instant, absolute: 1140 s after the 03:51 bedtime
    expect(series.hrMinAt).toEqual(new Date('2026-12-19T04:10:00.000Z'));
  });

  it('skips a night Garmin recorded for another day', () => {
    expect(buildPersonalNight(input({ day: '2026-12-20' }))).toBeNull();
  });

  it('skips an empty or off-wrist night', () => {
    expect(
      buildPersonalNight(
        input({ sleep: { ...recordedSleep, sleepTimeSeconds: 0 } }),
      ),
    ).toBeNull();
    expect(
      buildPersonalNight(
        input({ sleep: { ...recordedSleep, validation: 'OFF_WRIST' } }),
      ),
    ).toBeNull();
  });

  it('skips a night without usable timestamps', () => {
    expect(
      buildPersonalNight(
        input({ sleep: { ...recordedSleep, sleepStartTimestampGMT: null } }),
      ),
    ).toBeNull();
  });

  it('accepts the wrapped dailySleepDTO envelope', () => {
    const night = buildPersonalNight(
      input({ sleep: { dailySleepDTO: recordedSleep } }),
    );
    expect(night?.summary.score).toBe(76);
  });

  it('keeps the night when the series payloads are unusable', () => {
    const night = buildPersonalNight(
      input({
        heartRate: null,
        previousHeartRate: 'garbage',
        hrv: {
          hrvReadings: [{ hrvValue: null, readingTimeGMT: 'not-a-time' }],
        },
      }),
    );
    expect(night?.heartRate).toEqual([]);
    expect(night?.hrv).toEqual([]);
    expect(night?.summary.deepSeconds).toBe(1860);
  });
});
