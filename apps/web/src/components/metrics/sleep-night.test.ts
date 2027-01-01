import { describe, expect, it } from 'vitest';

import type { SleepNightDto, SleepNightSummary } from '@openathlete/shared';

import { hourTicks, nightClock, summaryStageRows } from './sleep-night-utils';

// 23:34 to 04:17 in Rome, whatever the viewer's timezone
const night = {
  startAt: '2026-12-17T22:34:00.000Z',
  endAt: '2026-12-18T03:17:00.000Z',
  utcOffsetMinutes: 60,
} as SleepNightDto;

describe('sleep night clock', () => {
  it("reads times on the bedtime's clock", () => {
    expect(nightClock(night.startAt, 60)).toBe('23:34');
    expect(nightClock(night.endAt, 60)).toBe('04:17');
  });

  it('ticks the full local hours of the night', () => {
    expect(hourTicks(night)).toEqual([
      26 * 60,
      86 * 60,
      146 * 60,
      206 * 60,
      266 * 60,
    ]);
  });
});

describe('summary stage rows', () => {
  // The recorded night of 2026-12-19: deep 5%, light 74%, rem 21%, awake time
  // without a share — Garmin sends none for it.
  const summary = {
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
  } as SleepNightSummary;

  it('keeps the recorded stages in legend order, with their shares', () => {
    expect(summaryStageRows(summary)).toEqual([
      { stage: 'DEEP', seconds: 1860, percentage: 5 },
      { stage: 'LIGHT', seconds: 25140, percentage: 74 },
      { stage: 'REM', seconds: 7140, percentage: 21 },
      { stage: 'AWAKE', seconds: 660, percentage: null },
    ]);
  });

  it('drops stages the device did not record — never a zero', () => {
    expect(
      summaryStageRows({ ...summary, awakeSeconds: null }).map(
        (row) => row.stage,
      ),
    ).toEqual(['DEEP', 'LIGHT', 'REM']);
    expect(
      summaryStageRows({
        ...summary,
        deepSeconds: null,
        lightSeconds: null,
        remSeconds: null,
        awakeSeconds: null,
      }),
    ).toEqual([]);
  });
});
