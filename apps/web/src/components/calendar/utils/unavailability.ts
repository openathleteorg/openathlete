import { addDays, differenceInCalendarDays, startOfDay } from 'date-fns';

import {
  Cycle,
  EVENT_TYPE,
  Event,
  SPORT_TYPE,
  periodAllowsSport,
} from '@openathlete/shared';

import { deletablePlan } from './week-actions';

/**
 * Sessions still to do between the cycle's first and last day, in a sport it
 * does not leave possible
 */
export function sessionsDuring(events: Event[], cycle: Cycle): Event[] {
  return deletablePlan(
    events.filter(
      (event) => covers(cycle, event.startDate) && !fits(event, cycle),
    ),
  );
}

const covers = (cycle: Cycle, date: Date) =>
  date >= startOfDay(new Date(cycle.startDate)) &&
  date < addDays(startOfDay(new Date(cycle.endDate)), 1);

/** The periods a session planned then, in that sport, would go against */
export const periodsAgainst = (
  session: { startDate: Date; sport: SPORT_TYPE; athleteId?: number | null },
  // The calendar has none before they load, or outside its page
  cycles: Cycle[] | undefined,
): Cycle[] =>
  (cycles ?? []).filter(
    (cycle) =>
      (!session.athleteId || cycle.athleteId === session.athleteId) &&
      covers(cycle, new Date(session.startDate)) &&
      !periodAllowsSport(cycle, session.sport),
  );

const fits = (event: Event, cycle: Cycle) =>
  (event.type === EVENT_TYPE.TRAINING ||
    event.type === EVENT_TYPE.COMPETITION) &&
  periodAllowsSport(cycle, event.sport);

/** Days to move sessions by so they land after the period, in order */
export function daysAfter(cycle: Cycle): number {
  return (
    differenceInCalendarDays(
      new Date(cycle.endDate),
      new Date(cycle.startDate),
    ) + 1
  );
}
