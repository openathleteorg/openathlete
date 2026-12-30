import {
  addDays,
  differenceInCalendarWeeks,
  endOfMonth,
  startOfMonth,
  startOfWeek,
} from 'date-fns';

/** The mondays of the weeks a month touches */
export function monthMondays(day: Date): Date[] {
  const first = startOfWeek(startOfMonth(day), { weekStartsOn: 1 });
  const count =
    differenceInCalendarWeeks(endOfMonth(day), first, { weekStartsOn: 1 }) + 1;
  return Array.from({ length: count }, (_, index) => addDays(first, index * 7));
}
