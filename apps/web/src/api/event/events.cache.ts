import { athleteKeys } from '@/api/athlete/athlete.keys';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { addDays } from 'date-fns';

import { EVENT_TYPE, Event } from '@openathlete/shared';

import { eventKeys } from './event.keys';

export function ownAthleteId(client: QueryClient) {
  return client.getQueryData<{ athleteId: number }>([athleteKeys.getMyAthlete])
    ?.athleteId;
}

/** A missing athlete id denotes the signed-in athlete or the coach's team. */
export function eventListsFor(client: QueryClient, event: Event) {
  const own = ownAthleteId(client);
  const coached = client.getQueryData<{ athleteId: number }[]>([
    athleteKeys.getCoachedAthletes,
  ]);
  return {
    queryKey: [eventKeys.getMyEvents],
    predicate: ({ queryKey }: { queryKey: QueryKey }) => {
      const [, isCoach, athleteId, start, end] = queryKey;
      if (event.athleteId == null) return false;
      if (start instanceof Date && event.endDate < start) return false;
      if (end instanceof Date && event.startDate > end) return false;
      if (athleteId != null) return athleteId === event.athleteId;
      return isCoach
        ? coached?.some((a) => a.athleteId === event.athleteId) === true
        : own === event.athleteId;
    },
  };
}

export function insertEventInLists(
  client: QueryClient,
  event: Event,
  tempId?: number,
) {
  client.setQueriesData<Event[]>(eventListsFor(client, event), (old) => {
    if (!old) return old;
    const filtered = old.filter((item) => item.eventId !== tempId);
    const index = filtered.findIndex((item) => item.eventId === event.eventId);
    if (index === -1) return [...filtered, event];
    filtered[index] = event;
    return filtered;
  });
}

const isPlanned = (event: Event) =>
  event.type === EVENT_TYPE.TRAINING || event.type === EVENT_TYPE.COMPETITION;

/**
 * Cached events once the activity is linked to the session, as the API does
 * it: an activity belongs to a single session, so it leaves any other one.
 * Unchanged when the activity is not in this list.
 */
export function linkActivityInEvents(
  events: Event[],
  sessionId: Event['eventId'],
  activityId: Event['eventId'],
): Event[] {
  const activity = events.find(
    (event) =>
      event.type === EVENT_TYPE.ACTIVITY && event.eventId === activityId,
  );
  if (!activity || activity.type !== EVENT_TYPE.ACTIVITY) return events;

  return events.map((event) => {
    if (!isPlanned(event)) return event;
    if (event.eventId === sessionId) {
      return {
        ...event,
        relatedActivity: activity,
        relatedActivityId: activity.eventActivityId,
      };
    }
    if (event.relatedActivity?.eventId === activityId) {
      return { ...event, relatedActivity: undefined, relatedActivityId: null };
    }
    return event;
  });
}

/**
 * Cached events once a training is marked done without a recording, or
 * unmarked with `done` null, as the API saves it
 */
export function markDoneInEvents(
  events: Event[],
  sessionId: Event['eventId'],
  done: {
    duration?: number | null;
    rpe?: number | null;
    note?: string | null;
  } | null,
): Event[] {
  return events.map((event) =>
    event.type === EVENT_TYPE.TRAINING && event.eventId === sessionId
      ? {
          ...event,
          doneAt: done ? new Date() : null,
          doneDuration: done?.duration ?? null,
          doneRpe: done?.rpe ?? null,
          doneNote: done?.note || null,
        }
      : event,
  );
}

/** Cached events once the session's activity is unlinked */
export function unlinkActivityInEvents(
  events: Event[],
  sessionId: Event['eventId'],
): Event[] {
  return events.map((event) =>
    isPlanned(event) && event.eventId === sessionId
      ? { ...event, relatedActivity: undefined, relatedActivityId: null }
      : event,
  );
}

/**
 * Cached events once moved by `offsetDays` calendar days, at the same local
 * time, as the API moves them.
 */
export function shiftEventsInCache(
  events: Event[],
  eventIds: Event['eventId'][],
  offsetDays: number,
): Event[] {
  const moving = new Set(eventIds);
  return events.map((event) =>
    moving.has(event.eventId)
      ? {
          ...event,
          startDate: addDays(event.startDate, offsetDays),
          endDate: addDays(event.endDate, offsetDays),
        }
      : event,
  );
}
