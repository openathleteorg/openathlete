import type { Event } from '@openathlete/shared';

export function workoutFileName(
  event: Pick<Event, 'name' | 'startDate'>,
  format: 'fit' | 'zwo',
) {
  const name =
    event.name
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'workout';
  const date = new Date(event.startDate);
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    '0',
  )}-${String(date.getDate()).padStart(2, '0')}`;
  return `${day}-${name}.${format}`;
}
