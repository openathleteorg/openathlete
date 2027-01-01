import type { QueryClient } from '@tanstack/react-query';

import type { Event } from '@openathlete/shared';

import { eventKeys } from './event.keys';

const MONTH_STALE_TIME = 5 * 60 * 1000;

interface Range {
  startDate: Date;
  endDate: Date;
}

export function calendarMonths({ startDate, endDate }: Range): Range[] {
  const months: Range[] = [];
  let current = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
  while (current <= endDate) {
    const next = new Date(current.getFullYear(), current.getMonth() + 1, 1);
    months.push({ startDate: current, endDate: new Date(next.getTime() - 1) });
    current = next;
  }
  return months;
}

function overlaps(event: Event, range: Range) {
  return event.startDate <= range.endDate && event.endDate >= range.startDate;
}

export function mergeCalendarEvents(
  lists: Event[][],
  range: Range,
  athleteId?: number,
) {
  const events = new Map<number, Event>();
  for (const list of lists) {
    for (const event of list) {
      if (athleteId !== undefined && event.athleteId !== athleteId) continue;
      const previous = events.get(event.eventId);
      if (
        !previous ||
        new Date(event.updatedAt) > new Date(previous.updatedAt)
      ) {
        events.set(event.eventId, event);
      }
    }
  }
  return [...events.values()]
    .filter((event) => overlaps(event, range))
    .sort(
      (a, b) =>
        a.startDate.getTime() - b.startDate.getTime() || a.eventId - b.eventId,
    );
}

export function calendarMonthKey(
  isCoach: boolean | undefined,
  athleteId: number | undefined,
  range: Range,
  projection?: string,
) {
  return [
    eventKeys.getMyEvents,
    isCoach,
    athleteId,
    range.startDate,
    range.endDate,
    projection,
    'calendar-month',
  ] as const;
}

/** Use the same event invalidation prefix as the existing calendar list. */
export async function fetchCalendarMonths({
  cache,
  isCoach,
  athleteId,
  range,
  projection,
  signal,
  fetchEvents,
}: {
  cache: QueryClient;
  isCoach?: boolean;
  athleteId?: number;
  range: Range;
  projection?: string;
  signal: AbortSignal;
  fetchEvents: (range: Range) => Promise<Event[]>;
}): Promise<Event[]> {
  const months = calendarMonths(range);
  const keys = months.map((month) =>
    calendarMonthKey(isCoach, athleteId, month, projection),
  );
  const now = Date.now();
  const missing = months.map((_, index) => {
    const state = cache.getQueryState<Event[]>(keys[index]);
    return (
      !state?.data ||
      state.isInvalidated ||
      now - state.dataUpdatedAt >= MONTH_STALE_TIME
    );
  });

  // Fetch consecutive missing months together. The first visit still needs
  // only one range request; a neighbouring month typically needs one new month.
  const groups: Array<{ first: number; last: number }> = [];
  missing.forEach((isMissing, index) => {
    if (!isMissing) return;
    const last = groups.at(-1);
    if (last && last.last === index - 1) last.last = index;
    else groups.push({ first: index, last: index });
  });

  const loaded = await Promise.all(
    groups.map(async ({ first, last }) => ({
      first,
      last,
      events: await fetchEvents({
        startDate: months[first].startDate,
        endDate: months[last].endDate,
      }),
    })),
  );
  signal.throwIfAborted();
  for (const { first, last, events } of loaded) {
    for (let index = first; index <= last; index++) {
      cache.setQueryData(
        keys[index],
        events.filter((event) => overlaps(event, months[index])),
      );
    }
  }

  return mergeCalendarEvents(
    keys.map((key) => cache.getQueryData<Event[]>(key) ?? []),
    range,
    athleteId,
  );
}
