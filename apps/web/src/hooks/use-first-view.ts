import { useEffect, useState } from 'react';

const SEEN = 'openathlete_last_activity_seen';
const NEW_FOR_MS = 48 * 60 * 60 * 1000;

/** Whether this recent activity opens for the first time on this device */
export function useFirstView({
  eventId,
  startDate,
}: {
  eventId: number;
  startDate: Date;
}): boolean {
  const [first] = useState(
    () =>
      Date.now() - startDate.getTime() < NEW_FOR_MS &&
      // Ids only grow: the last one seen covers those before it
      eventId > Number(localStorage.getItem(SEEN) ?? 0),
  );
  useEffect(() => {
    if (first) localStorage.setItem(SEEN, String(eventId));
  }, [first, eventId]);
  return first;
}
