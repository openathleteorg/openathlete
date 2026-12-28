import { isSameDay } from 'date-fns';

import { EVENT_TYPE, type Event } from '@openathlete/shared';

import { isPlannedEvent, isSessionDone } from './utils/compliance';

export interface TeamDay {
  /** Sessions and what was done without a plan, athletes in their own order */
  sessions: Event[];
  /** Athletes with nothing planned and nothing done */
  free: number[];
  planned: number;
  done: number;
}

/** A coach's day: every athlete's sessions, and who has none. */
export function teamDay(
  events: Event[],
  athleteIds: number[],
  day: Date,
): TeamDay {
  const today = events.filter((event) => isSameDay(event.startDate, day));
  const planned = today.filter(isPlannedEvent);
  // A done session already stands for its activity
  const linked = new Set(
    planned.map((event) => event.relatedActivity?.eventId),
  );
  const rank = new Map(athleteIds.map((id, index) => [id, index]));
  const sessions = today
    .filter(
      (event) =>
        rank.has(event.athleteId ?? 0) &&
        (isPlannedEvent(event) ||
          (event.type === EVENT_TYPE.ACTIVITY && !linked.has(event.eventId))),
    )
    .sort(
      (a, b) =>
        (rank.get(a.athleteId ?? 0) ?? 0) - (rank.get(b.athleteId ?? 0) ?? 0) ||
        a.startDate.getTime() - b.startDate.getTime(),
    );
  const busy = new Set(sessions.map((event) => event.athleteId));
  const counted = sessions.filter(isPlannedEvent);
  return {
    sessions,
    free: athleteIds.filter((id) => !busy.has(id)),
    planned: counted.length,
    done: counted.filter(isSessionDone).length,
  };
}
