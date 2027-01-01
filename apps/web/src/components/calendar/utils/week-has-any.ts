import { format } from 'date-fns';

/** Whether any day of the week has an entry, so all its days keep the line */
export function weekHasAny(
  week: Date[],
  byDate: Record<string, unknown>,
): boolean {
  return week.some((day) => !!byDate[format(day, 'yyyy-MM-dd')]);
}
