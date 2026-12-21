import { describe, expect, it } from 'vitest';

import type { SleepNightDto } from '@openathlete/shared';

import { hourTicks, nightClock } from './sleep-night-utils';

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
