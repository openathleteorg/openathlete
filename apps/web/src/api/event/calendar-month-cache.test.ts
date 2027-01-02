import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import type { Event } from '@openathlete/shared';

import {
  cachedCalendarEvents,
  calendarMonthKey,
  calendarMonths,
  fetchCalendarMonths,
} from './calendar-month-cache';
import { eventKeys } from './event.keys';

const date = (month: number, day = 1) => new Date(2026, month - 1, day);
const range = (first: number, last: number) => ({
  startDate: date(first),
  endDate: new Date(date(last + 1).getTime() - 1),
});
const event = (
  eventId: number,
  startDate: Date,
  endDate = startDate,
  updatedAt = date(12),
) =>
  ({
    eventId,
    athleteId: 1,
    startDate,
    endDate,
    updatedAt,
  }) as Event;

function setup(events: Event[] = []) {
  const cache = new QueryClient();
  const fetchEvents = vi.fn(
    async ({ startDate, endDate }: { startDate: Date; endDate: Date }) =>
      events.filter(
        (item) => item.startDate <= endDate && item.endDate >= startDate,
      ),
  );
  const read = (
    first: number,
    last: number,
    projection?: string,
    athleteId = 1,
    signal = new AbortController().signal,
  ) =>
    fetchCalendarMonths({
      cache,
      isCoach: true,
      athleteId,
      range: range(first, last),
      projection,
      signal,
      fetchEvents,
    });
  return { cache, fetchEvents, read };
}

describe('calendar month cache', () => {
  it('keeps local month boundaries contiguous across both Paris clock changes', () => {
    vi.stubEnv('TZ', 'Europe/Paris');
    try {
      for (const [month, hours] of [
        [3, 743],
        [10, 745],
      ]) {
        const [current, next] = calendarMonths(range(month, month + 1));
        expect(current.endDate.getTime() + 1).toBe(next.startDate.getTime());
        expect(next.startDate.getHours()).toBe(0);
        expect(next.startDate.getDate()).toBe(1);
        expect(next.startDate.getTime() - current.startDate.getTime()).toBe(
          hours * 3600000,
        );
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('loads the initial range in one request, then only the missing adjacent month', async () => {
    const events = [
      event(1, date(10)),
      event(2, date(11)),
      event(3, date(12)),
      event(4, date(9)),
    ];
    const { cache, fetchEvents, read } = setup(events);
    try {
      expect((await read(10, 12)).map((item) => item.eventId)).toEqual([
        1, 2, 3,
      ]);
      expect(fetchEvents).toHaveBeenCalledExactlyOnceWith(range(10, 12));
      expect((await read(9, 11)).map((item) => item.eventId)).toEqual([
        4, 1, 2,
      ]);
      expect(fetchEvents).toHaveBeenLastCalledWith(range(9, 9));
      await read(10, 12);
      expect(fetchEvents).toHaveBeenCalledTimes(2);
    } finally {
      cache.clear();
    }
  });

  it('keeps overlapping multi-day events once and includes events spanning the entire requested range', async () => {
    const long = event(1, date(8), date(12, 5));
    const crossing = event(2, date(10, 31), date(11, 2));
    const { cache, read } = setup([long, crossing]);
    try {
      expect(await read(10, 11)).toEqual([long, crossing]);
    } finally {
      cache.clear();
    }
  });

  it('refreshes invalidated months and does not share athlete or projection caches', async () => {
    const { cache, fetchEvents, read } = setup();
    try {
      await read(10, 12);
      await cache.invalidateQueries({
        queryKey: [eventKeys.getMyEvents],
        refetchType: 'none',
      });
      await read(10, 12);
      expect(fetchEvents).toHaveBeenCalledTimes(2);
      await read(10, 12, 'calendar-summary');
      await read(10, 12, undefined, 2);
      expect(fetchEvents).toHaveBeenCalledTimes(4);
    } finally {
      cache.clear();
    }
  });

  it('previews nothing while the visible month itself is missing', async () => {
    const { cache, read } = setup([event(1, date(10)), event(2, date(11))]);
    const preview = (from: number, to: number) =>
      cachedCalendarEvents({
        cache,
        isCoach: true,
        athleteId: 1,
        range: range(from, to),
      })?.map((item) => item.eventId);
    try {
      await read(10, 10);
      expect(preview(9, 11)).toEqual([1]);
      expect(preview(10, 12)).toBeUndefined();
    } finally {
      cache.clear();
    }
  });

  it('refetches stale buckets while reusing fresh empty buckets', async () => {
    const { cache, fetchEvents, read } = setup();
    try {
      await read(10, 12);
      const october = calendarMonths(range(10, 12))[0];
      cache.setQueryData(calendarMonthKey(true, 1, october), [], {
        updatedAt: Date.now() - 300001,
      });
      await read(10, 12);
      expect(fetchEvents).toHaveBeenCalledTimes(2);
      expect(fetchEvents).toHaveBeenLastCalledWith(range(10, 10));
    } finally {
      cache.clear();
    }
  });

  it('does not publish results from an aborted range request', async () => {
    const { cache, fetchEvents, read } = setup();
    const controller = new AbortController();
    fetchEvents.mockImplementationOnce(async () => {
      controller.abort();
      return [];
    });
    try {
      await expect(
        read(10, 12, undefined, 1, controller.signal),
      ).rejects.toThrow();
      expect(
        cache.getQueriesData({ queryKey: [eventKeys.getMyEvents] }),
      ).toEqual([]);
    } finally {
      cache.clear();
    }
  });
});
