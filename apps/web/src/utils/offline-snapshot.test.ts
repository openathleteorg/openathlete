// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { User } from '@openathlete/shared';

import { ACCESS_TOKEN } from './local-storage';
import {
  offlineEvents,
  rememberForOffline,
  restoreOffline,
} from './offline-snapshot';
import { queryClient } from './query-client';

const native = vi.hoisted(() => ({ value: true }));
vi.mock('./capacitor', async (original) => ({
  ...(await original<typeof import('./capacitor')>()),
  isCapacitor: () => native.value,
}));

const user = { userId: 1 } as User;
const day = (date: number, hours = 0) => new Date(2026, 11, date, hours);
const key = (from: Date, to: Date) => [
  'EventAPI.getMyEvents',
  undefined,
  undefined,
  from,
  to,
];
const leave = () => {
  Object.defineProperty(document, 'visibilityState', {
    value: 'hidden',
    configurable: true,
  });
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('offline snapshot', () => {
  beforeEach(() => {
    localStorage.clear();
    queryClient.clear();
    native.value = true;
    localStorage.setItem(ACCESS_TOKEN, 'token');
    queryClient.setQueryData(key(day(1), day(20)), [
      { eventId: 1, startDate: day(5, 9) },
      { eventId: 2, startDate: day(18, 9) },
    ]);
    queryClient.setQueryData(['MessagesAPI.getThreads'], ['private']);
  });

  // First: the module remembers the account of the tests after it
  it('keeps nothing in a browser', () => {
    native.value = false;
    rememberForOffline(user);
    leave();
    native.value = true;
    expect(restoreOffline()).toBeNull();
  });

  it('brings the sessions back, dates included, for another range of days', () => {
    rememberForOffline(user);
    leave();
    expect(localStorage.getItem('openathlete_offline_snapshot')).not.toContain(
      'private',
    );
    queryClient.clear();

    expect(restoreOffline()).toEqual(user);
    expect(offlineEvents(key(day(6), day(25)))).toEqual([
      { eventId: 2, startDate: day(18, 9) },
    ]);
  });

  it('does not use a compact calendar entry to fill a full event-list query', () => {
    queryClient.setQueryData(
      [...key(day(21), day(31)), 'calendar-summary'],
      [{ eventId: 3, startDate: day(23, 9) }],
    );
    rememberForOffline(user);
    leave();
    queryClient.clear();
    expect(restoreOffline()).toEqual(user);
    expect(offlineEvents(key(day(21), day(31)))).toBeUndefined();
    expect(
      offlineEvents([...key(day(21), day(31)), 'calendar-summary']),
    ).toEqual([{ eventId: 3, startDate: day(23, 9) }]);
  });

  it('keeps nothing once signed out', () => {
    rememberForOffline(user);
    localStorage.clear();
    leave();
    expect(restoreOffline()).toBeNull();
  });
});
