/**
 * The period a single day stands for, from its first moment to its last:
 * where the dialog of a new period starts when it is asked for from a day.
 * Its end is changed in the dialog.
 */
export function periodOn(day: Date): [start: Date, end: Date] {
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const end = new Date(day);
  end.setHours(23, 59, 59, 999);
  return [start, end];
}
