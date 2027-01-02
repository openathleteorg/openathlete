import { isUnavailableKind } from '@/components/calendar/utils/cycle-kind';
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';

import { Cycle, EVENT_TYPE, Event } from '@openathlete/shared';

/** The weeks the board can show at once */
export const BOARD_WEEKS = [1, 2, 4] as const;

export const dayKey = (date: Date) => format(date, 'yyyy-MM-dd');

/** Every day shown, in rows of one week */
export function boardWeeks(monday: Date, weeks: number): Date[][] {
  return Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => addDays(monday, week * 7 + day)),
  );
}

/**
 * One athlete's events by local day, in the order of the day. A planned
 * session with its activity is left out, as in the calendar: the activity
 * stands for both. Questionnaires are too: there is nothing to align in them,
 * and a daily one would fill the board.
 */
export function eventsByDay(events: Event[]): Map<string, Event[]> {
  const days = new Map<string, Event[]>();
  const sorted = [...events].sort(
    (a, b) => a.startDate.getTime() - b.startDate.getTime(),
  );
  for (const event of sorted) {
    if (event.type === EVENT_TYPE.QUESTIONNAIRE) continue;
    if (
      event.type !== EVENT_TYPE.ACTIVITY &&
      'relatedActivity' in event &&
      event.relatedActivity
    ) {
      continue;
    }
    const key = dayKey(event.startDate);
    days.set(key, [...(days.get(key) ?? []), event]);
  }
  return days;
}

/**
 * The periods that leave no or only some sports possible (travel, illness,
 * injury) and cover a day.
 * Their last day counts, whatever the hour the period ends at.
 */
export const unavailableOn = (cycles: Cycle[], day: string): Cycle[] =>
  cycles.filter(
    ({ kind, startDate, endDate }) =>
      isUnavailableKind(kind) &&
      dayKey(startDate) <= day &&
      day <= dayKey(endDate),
  );

/** A day of one of the two athletes: where a session can be dropped */
export interface BoardCell {
  athleteId: number;
  day: string;
}

export type BoardDrop = { kind: 'move'; offsetDays: number } | { kind: 'copy' };

/**
 * What dropping a session on a day does: it moves within the calendar of its
 * athlete, and is copied to the other one's. Null when nothing happens: on its
 * own day, or for an activity, which stays on the day it was done.
 */
export function dropOf(event: Event, cell: BoardCell): BoardDrop | null {
  if (event.type === EVENT_TYPE.ACTIVITY) return null;
  if (event.athleteId !== cell.athleteId) return { kind: 'copy' };
  const offsetDays = differenceInCalendarDays(
    parseISO(cell.day),
    event.startDate,
  );
  return offsetDays === 0 ? null : { kind: 'move', offsetDays };
}

/**
 * The two athletes to show: those of the address when the coach follows them,
 * else the first ones of the list. Never the same one twice.
 */
export function pickPair(
  athleteIds: number[],
  left: number | null,
  right: number | null,
): [number | undefined, number | undefined] {
  const known = (id: number | null) =>
    id !== null && athleteIds.includes(id) ? id : undefined;
  const wanted = known(right);
  const first = known(left) ?? athleteIds.find((id) => id !== wanted);
  const second =
    wanted !== undefined && wanted !== first
      ? wanted
      : athleteIds.find((id) => id !== first);
  return [first, second];
}
