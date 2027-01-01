import { addDays, differenceInCalendarDays, startOfDay } from 'date-fns';

import {
  Cycle,
  EVENT_TYPE,
  Event,
  periodAllowsSport,
} from '@openathlete/shared';

import { deletablePlan } from './week-actions';

/**
 * Sessions still to do between the cycle's first and last day, in a sport it
 * does not leave possible
 */
export function sessionsDuring(events: Event[], cycle: Cycle): Event[] {
  const start = startOfDay(new Date(cycle.startDate));
  const end = addDays(startOfDay(new Date(cycle.endDate)), 1);
  return deletablePlan(
    events.filter(
      (event) =>
        event.startDate >= start &&
        event.startDate < end &&
        !fits(event, cycle),
    ),
  );
}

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
