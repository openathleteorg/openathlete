import { type Event, isTimeZone } from '@openathlete/shared';

export function workoutFileName(
  event: Pick<Event, 'name' | 'startDate'>,
  format: 'fit' | 'zwo',
  timeZone?: string | null,
) {
  const name =
    event.name
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'workout';
  const date = new Date(event.startDate);
  // Match workout sync: the athlete's day, with UTC for missing or invalid zones.
  const zone = timeZone && isTimeZone(timeZone) ? timeZone : 'UTC';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const { year, month, day } = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return `${year}-${month}-${day}-${name}.${format}`;
}
