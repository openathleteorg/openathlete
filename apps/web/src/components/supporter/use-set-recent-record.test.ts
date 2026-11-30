import { describe, expect, it, vi } from 'vitest';

import { RECORD_TYPE } from '@openathlete/shared';

import { holdsAllTimeRecord } from './use-set-recent-record';

// The hook's own query is not needed to test the rule
vi.mock('@/api/record', () => ({ useGetRecordsQuery: vi.fn() }));

describe('holdsAllTimeRecord', () => {
  const allTime = [
    { type: RECORD_TYPE.SPEED, eventId: 12 },
    { type: RECORD_TYPE.POWER, eventId: 30 },
    { type: RECORD_TYPE.HEARTRATE, eventId: 44 },
    { type: RECORD_TYPE.SPEED, eventId: null },
  ];

  it('is true for the activity an all-time pace or power best comes from', () => {
    expect(holdsAllTimeRecord(12, allTime)).toBe(true);
    expect(holdsAllTimeRecord(30, allTime)).toBe(true);
  });

  it('is false for any other activity, whatever its own best efforts', () => {
    expect(holdsAllTimeRecord(13, allTime)).toBe(false);
    expect(holdsAllTimeRecord(13, [])).toBe(false);
  });

  it('does not count a heart rate best: nobody trains for it', () => {
    expect(holdsAllTimeRecord(44, allTime)).toBe(false);
  });
});
