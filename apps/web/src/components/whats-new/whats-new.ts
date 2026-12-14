import { useCurrentSubscription } from '@/api/subscription';
import { useUserRoles } from '@/contexts/auth';
import { type FeatureState, featureState } from '@/hooks/use-feature';
import { type PurchaseChannel, purchaseChannel } from '@/utils/capacitor';
import { useCallback, useMemo, useSyncExternalStore } from 'react';

import { FeatureAccessMap, UserRole } from '@openathlete/shared';

import { WHATS_NEW, type WhatsNewEntry } from './entries';

const DAY_MS = 24 * 60 * 60 * 1000;
/** An entry nobody opened stops lighting the dot after this many days */
export const UNREAD_DAYS = 60;
const KEY = 'oa.whatsNew.seen';

export interface WhatsNewItem extends WhatsNewEntry {
  /** What the user may do with its feature; null when it has none */
  state: FeatureState | null;
}

/**
 * The entries this user may see, with their rights on each. A build that
 * cannot sell an entry's feature leaves the entry out, as it does its lock.
 */
export function visibleEntries(
  entries: readonly WhatsNewEntry[],
  context: {
    roles: UserRole[] | undefined;
    features: Partial<FeatureAccessMap> | undefined;
    channel: PurchaseChannel;
  },
): WhatsNewItem[] {
  return entries
    .filter(
      (entry) => entry.audience !== 'coach' || context.roles?.includes('COACH'),
    )
    .map((entry) => ({
      ...entry,
      state: entry.feature
        ? featureState(
            entry.feature,
            context.features?.[entry.feature],
            context.channel,
          )
        : null,
    }))
    .filter((entry) => !entry.state?.hidden);
}

/** An entry about a perk: one the user has or misses through a plan */
export function isPerkEntry(entry: WhatsNewItem): boolean {
  return entry.state?.reason != null && entry.state.reason !== 'free';
}

/** Entries not read on this device, old ones left out */
export function unreadIds(
  entries: readonly WhatsNewEntry[],
  seen: readonly string[],
  now: Date,
): Set<string> {
  const oldest = new Date(now.getTime() - UNREAD_DAYS * DAY_MS)
    .toISOString()
    .slice(0, 10);
  return new Set(
    entries
      .filter((entry) => entry.date >= oldest && !seen.includes(entry.id))
      .map((entry) => entry.id),
  );
}

// shortcut: read state is kept per device, so a phone and a laptop each
// show the dot once; move it to the user's account if that annoys
const listeners = new Set<() => void>();

function readSeen(): string {
  try {
    return window.localStorage.getItem(KEY) ?? '[]';
  } catch {
    return '[]';
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function parseSeen(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.map(String) : [];
  } catch {
    return [];
  }
}

/** The What's new entries of the signed-in user, and which are unread */
export function useWhatsNew() {
  const { data } = useCurrentSubscription();
  const roles = useUserRoles();
  const raw = useSyncExternalStore(subscribe, readSeen);
  const entries = useMemo(
    () =>
      visibleEntries(WHATS_NEW, {
        roles,
        features: data?.features,
        channel: purchaseChannel(),
      }),
    [roles, data?.features],
  );
  const unread = useMemo(
    () => unreadIds(entries, parseSeen(raw), new Date()),
    [entries, raw],
  );
  const markSeen = useCallback(() => {
    // Only what this user was shown: an entry for coaches stays unread for
    // an athlete who becomes one
    const ids = new Set([
      ...parseSeen(readSeen()),
      ...entries.map((entry) => entry.id),
    ]);
    try {
      window.localStorage.setItem(
        KEY,
        JSON.stringify(
          WHATS_NEW.map((entry) => entry.id).filter((id) => ids.has(id)),
        ),
      );
    } catch {
      // Private mode or blocked storage: the dot comes back, nothing else
    }
    listeners.forEach((listener) => listener());
  }, [entries]);

  return { entries, unread, markSeen };
}
