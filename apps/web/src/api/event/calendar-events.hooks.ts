import { offlineEvents } from '@/utils/offline-snapshot';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useRef } from 'react';

import type { Event } from '@openathlete/shared';

import {
  cachedCalendarEvents,
  fetchCalendarMonths,
} from './calendar-month-cache';
import { EventAPI } from './event.api';
import { eventKeys } from './event.keys';

export function useCalendarEventsQuery(
  isCoach: boolean | undefined,
  athleteId: number | undefined,
  startDate: Date,
  endDate: Date,
  { cacheByMonth, retry }: { cacheByMonth: boolean; retry?: false },
) {
  const cache = useQueryClient();
  const visit = useRef<{
    isCoach?: boolean;
    athleteId?: number;
    firstRange?: number;
  }>(null);
  // Socket updates only reach this view while it is mounted. Reuse buckets
  // within a visit, and keep the last range visible while it refreshes.
  useLayoutEffect(() => {
    const scope = [eventKeys.getMyEvents, isCoach, athleteId];
    cache.removeQueries({
      queryKey: scope,
      predicate: ({ queryKey }) => queryKey[6] === 'calendar-month',
    });
    visit.current = { isCoach, athleteId };
    void cache.invalidateQueries({
      queryKey: scope,
      predicate: ({ queryKey }) => queryKey[6] === 'calendar-range',
      refetchType: 'none',
    });
  }, [cache, isCoach, athleteId]);

  const request = {
    cache,
    isCoach,
    athleteId,
    range: { startDate, endDate },
    projection: 'calendar-summary',
  };
  const queryKey = [
    eventKeys.getMyEvents,
    isCoach,
    athleteId,
    startDate,
    endDate,
    request.projection,
    ...(cacheByMonth ? ['calendar-range'] : []),
  ];
  return useQuery<Event[]>({
    queryKey,
    retry,
    refetchOnMount: 'always',
    placeholderData: () => {
      // A new visit renders before the layout effect clears old buckets.
      if (
        cacheByMonth &&
        visit.current &&
        visit.current.isCoach === isCoach &&
        visit.current.athleteId === athleteId
      ) {
        const events = cachedCalendarEvents(request);
        if (events?.length) return events;
      }
      return offlineEvents(queryKey);
    },
    queryFn: ({ signal }) => {
      const fetchEvents = (range: { startDate: Date; endDate: Date }) =>
        EventAPI.getMyEvents(
          isCoach,
          athleteId,
          range.startDate,
          range.endDate,
          true,
          signal,
        );
      if (!cacheByMonth) return fetchEvents({ startDate, endDate });

      // Keep the first visit batched. On navigation, let the visible month
      // render before waiting for the days at the edges of the calendar.
      const current = visit.current;
      if (current) current.firstRange ??= startDate.getTime();
      const navigating = current?.firstRange !== startDate.getTime();
      return fetchCalendarMonths({
        ...request,
        signal,
        fetchEvents,
        // Once the range is on screen, a partial list would make days vanish
        onVisible:
          navigating && cache.getQueryData(queryKey) === undefined
            ? (events) => {
                // A cancelled fetch keeps manual writes. Mark the preview
                // stale so revisiting the range still loads missing neighbours.
                cache.setQueryData(queryKey, events, { updatedAt: 0 });
              }
            : undefined,
      });
    },
  });
}
