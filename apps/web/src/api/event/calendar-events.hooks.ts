import { offlineEvents } from '@/utils/offline-snapshot';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import type { Event } from '@openathlete/shared';

import { fetchCalendarMonths } from './calendar-month-cache';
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
  const queryKey = [
    eventKeys.getMyEvents,
    isCoach,
    athleteId,
    startDate,
    endDate,
    'calendar-summary',
    ...(cacheByMonth ? ['calendar-range'] : []),
  ];
  return useQuery<Event[]>({
    queryKey,
    retry,
    refetchOnMount: true,
    placeholderData: () => offlineEvents(queryKey),
    queryFn: ({ signal }) => {
      const fetchEvents = (range: { startDate: Date; endDate: Date }) =>
        EventAPI.getMyEvents(
          isCoach,
          athleteId,
          range.startDate,
          range.endDate,
          true,
        );
      return cacheByMonth
        ? fetchCalendarMonths({
            cache,
            isCoach,
            athleteId,
            range: { startDate, endDate },
            projection: 'calendar-summary',
            signal,
            fetchEvents,
          })
        : fetchEvents({ startDate, endDate });
    },
  });
}
