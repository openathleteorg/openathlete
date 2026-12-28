import { athleteKeys } from '@/api/athlete/athlete.keys';
import { eventKeys } from '@/api/event/event.keys';
import { metricKeys } from '@/api/metric/metric.keys';
import { userKeys } from '@/api/user/user.keys';
import { type QueryKey, dehydrate, hydrate } from '@tanstack/react-query';

import type { Event, User } from '@openathlete/shared';

import { isCapacitor } from './capacitor';
import { ACCESS_TOKEN } from './local-storage';
import { queryClient } from './query-client';

/** In localStorage, which signing out empties */
const SNAPSHOT = 'openathlete_offline_snapshot';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** What an athlete opens without a connection: their sessions and profile */
const KEPT = new Set<unknown>([
  userKeys.getMe,
  athleteKeys.getMyAthlete,
  athleteKeys.getMyCoaches,
  eventKeys.getMyEvents,
  eventKeys.getEvent,
  eventKeys.getUpcomingCompetitions,
  metricKeys.getLatestMetrics,
  'QuestionnaireAPI',
]);

let currentUser: User | null = null;
let restored = false;

/** JSON turns dates into text: they are tagged to come back as dates */
function tagDates(this: Record<string, unknown>, key: string, value: unknown) {
  const raw = this[key];
  return raw instanceof Date ? { $date: raw.getTime() } : value;
}
const readDates = (_: string, value: unknown) =>
  value && typeof value === 'object' && '$date' in value
    ? new Date(value.$date as number)
    : value;

function save() {
  // Signed out in the meantime: nothing of the account stays behind
  if (!currentUser || !localStorage.getItem(ACCESS_TOKEN)) return;
  const state = dehydrate(queryClient, {
    shouldDehydrateQuery: ({ queryKey, state: { status } }) =>
      status === 'success' &&
      KEPT.has(queryKey[0]) &&
      queryKey[6] !== 'calendar-month',
    shouldDehydrateMutation: () => false,
  });
  try {
    localStorage.setItem(
      SNAPSHOT,
      JSON.stringify(
        { savedAt: Date.now(), user: currentUser, state },
        tagDates,
      ),
    );
  } catch {
    // Storage full: the previous snapshot stays
  }
}

/**
 * The apps keep the last screens of the signed-in account on the device, to
 * open without a connection. Never in a browser, which others may use.
 */
export function rememberForOffline(user: User) {
  // Kept screens are older than the server's: they are asked again
  if (restored) void queryClient.invalidateQueries();
  restored = false;
  if (!isCapacitor()) return;
  if (!currentUser) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') save();
    });
  }
  currentUser = user;
}

/** The account of the last snapshot, its screens back in the cache. */
export function restoreOffline(): User | null {
  if (!isCapacitor()) return null;
  try {
    const { savedAt, user, state } = JSON.parse(
      localStorage.getItem(SNAPSHOT) ?? '{}',
      readDates,
    );
    if (!user || Date.now() - savedAt > MAX_AGE_MS) return null;
    hydrate(queryClient, state);
    restored = true;
    return user;
  } catch {
    return null;
  }
}

/**
 * A range of days the snapshot never held as such (it was taken another
 * day): made of the ranges it did hold.
 */
export function offlineEvents([
  root,
  isCoach,
  athleteId,
  from,
  to,
  projection,
]: QueryKey): Event[] | undefined {
  if (!restored || !(from instanceof Date) || !(to instanceof Date)) return;
  const found = new Map<number, Event>();
  for (const [key, events] of queryClient.getQueriesData<Event[]>({
    queryKey: [root],
  })) {
    // Saved as JSON, a missing part of the key comes back as null
    if ((key[1] ?? undefined) !== isCoach) continue;
    if ((key[2] ?? undefined) !== athleteId) continue;
    if (projection !== 'calendar-summary' && key[5] === 'calendar-summary')
      continue;
    for (const event of events ?? []) {
      if (event.startDate >= from && event.startDate <= to) {
        found.set(event.eventId, event);
      }
    }
  }
  return found.size > 0 ? [...found.values()] : undefined;
}
