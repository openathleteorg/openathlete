import { registerPlugin } from '@capacitor/core';
import { QueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';

import {
  ImportAppleHealthMetricsDto,
  ImportedActivityDto,
  SPORT_TYPE,
} from '@openathlete/shared';

import client, { routes } from './axios';
import { sportTypeLabelMap } from './label-map/core/sport-type.label-map';
import { getSelectedServerUrl } from './mobile-server';

/**
 * Apple Health, read by the iOS app (ios/App/App/AppleHealthPlugin.swift)
 * and sent to the athlete's own instance: workouts as TCX files, daily
 * values as metrics. Nothing goes through a third party, and what was
 * synced is remembered per server and account on this phone only.
 */

export interface AppleHealthWorkout {
  /** HealthKit's UUID */
  id: string;
  sport: SPORT_TYPE;
  startDate: string;
  endDate: string;
  /** The app that recorded it ("Workout", "Strava"...) */
  source: string;
  tcx: string;
}

interface AppleHealthPlugin {
  isAvailable(): Promise<{ available: boolean }>;
  requestAuthorization(): Promise<void>;
  readWorkouts(options: {
    anchor?: string;
    since: string;
    limit: number;
  }): Promise<{
    workouts: AppleHealthWorkout[];
    anchor: string | null;
    more: boolean;
  }>;
  readDailyMetrics(options: {
    from: string;
    to: string;
  }): Promise<ImportAppleHealthMetricsDto>;
}

export const AppleHealth = registerPlugin<AppleHealthPlugin>('AppleHealth');

/** How far back the first sync goes */
const HISTORY_DAYS = 30;
/** Sleep and HRV of the last nights can still change: read them again */
const METRICS_OVERLAP_DAYS = 2;
const WORKOUTS_PER_READ = 10;
/** The API takes up to 2,000 values a request */
const METRICS_PER_REQUEST = 2000;
const DAY_MS = 86400000;

export interface AppleHealthState {
  /** ISO: workouts that started before are not imported */
  since: string;
  /** HealthKit's mark of the workouts already sent */
  anchor?: string;
  /** YYYY-MM-DD: the last day whose values were sent */
  metricsUntil?: string;
  /** ISO */
  lastSyncAt?: string;
}

const storageKey = (userId: number) =>
  `apple_health:${getSelectedServerUrl() ?? ''}:${userId}`;

export function readAppleHealthState(userId: number): AppleHealthState | null {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    return raw ? (JSON.parse(raw) as AppleHealthState) : null;
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();

/** Called when the state of any account changes: connected, synced */
export function subscribeAppleHealth(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function writeAppleHealthState(userId: number, state: AppleHealthState | null) {
  if (state) localStorage.setItem(storageKey(userId), JSON.stringify(state));
  else localStorage.removeItem(storageKey(userId));
  listeners.forEach((listener) => listener());
}

/** Asks iOS for access, then starts syncing this account from this phone. */
export async function connectAppleHealth(userId: number, now = new Date()) {
  const { available } = await AppleHealth.isAvailable();
  if (!available) throw new Error('APPLE_HEALTH_UNAVAILABLE');
  await AppleHealth.requestAuthorization();
  if (!readAppleHealthState(userId))
    writeAppleHealthState(userId, {
      since: new Date(now.getTime() - HISTORY_DAYS * DAY_MS).toISOString(),
    });
}

/**
 * Stops syncing from this phone. What was imported stays; iOS keeps the
 * access until the user revokes it in Settings > Health.
 */
export function disconnectAppleHealth(userId: number) {
  writeAppleHealthState(userId, null);
}

/** YYYY-MM-DD on the phone's calendar */
function localDay(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * A workout the API will never take, so retrying cannot help: already in
 * the calendar from another source (409), or not a usable recording.
 */
const isFinalRefusal = (error: unknown) =>
  isAxiosError(error) && [400, 409, 413].includes(error.response?.status ?? 0);

export interface AppleHealthDeps {
  plugin: Pick<AppleHealthPlugin, 'readWorkouts' | 'readDailyMetrics'>;
  uploadWorkout: (
    workout: AppleHealthWorkout,
    name: string,
  ) => Promise<ImportedActivityDto>;
  uploadMetrics: (dto: ImportAppleHealthMetricsDto) => Promise<unknown>;
  workoutName: (sport: SPORT_TYPE) => string;
  now: () => Date;
}

const defaultDeps = (
  workoutName: AppleHealthDeps['workoutName'],
): AppleHealthDeps => ({
  plugin: AppleHealth,
  uploadWorkout: async (workout, name) => {
    const body = new FormData();
    body.append('file', new Blob([workout.tcx]), 'workout.tcx');
    body.append('name', name);
    body.append('sport', workout.sport);
    body.append('workoutId', workout.id);
    const res = await client.post<ImportedActivityDto>(
      routes.activityImport.appleHealth,
      body,
    );
    return res.data;
  },
  uploadMetrics: (dto) => client.post(routes.metric.importAppleHealth, dto),
  workoutName,
  now: () => new Date(),
});

export interface AppleHealthSyncResult {
  /** Workouts added to the calendar */
  imported: number;
  /** Daily values sent */
  metrics: number;
}

const running = new Map<string, Promise<AppleHealthSyncResult | null>>();

/**
 * Sends what Health has that the instance hasn't yet. Returns null when the
 * account is not connected on this phone. Calls during a sync join it. A
 * failure stops the sync without losing its place: the workouts not sent
 * are read again next time.
 */
export function syncAppleHealth(
  userId: number,
  workoutName: AppleHealthDeps['workoutName'],
  deps: AppleHealthDeps = defaultDeps(workoutName),
): Promise<AppleHealthSyncResult | null> {
  const key = storageKey(userId);
  const pending = running.get(key);
  if (pending) return pending;
  const sync = runSync(userId, deps).finally(() => running.delete(key));
  running.set(key, sync);
  return sync;
}

async function runSync(
  userId: number,
  deps: AppleHealthDeps,
): Promise<AppleHealthSyncResult | null> {
  let state = readAppleHealthState(userId);
  if (!state) return null;
  const result = { imported: 0, metrics: 0 };
  const save = (next: AppleHealthState) => {
    // Disconnected meanwhile: keep it that way
    if (!readAppleHealthState(userId)) return;
    state = next;
    writeAppleHealthState(userId, next);
  };

  let more = true;
  while (more) {
    const read = await deps.plugin.readWorkouts({
      anchor: state.anchor,
      since: state.since,
      limit: WORKOUTS_PER_READ,
    });
    for (const workout of read.workouts) {
      try {
        const saved = await deps.uploadWorkout(
          workout,
          deps.workoutName(workout.sport),
        );
        if (!saved.alreadyImported) result.imported++;
      } catch (error) {
        if (!isFinalRefusal(error)) throw error;
      }
    }
    save({ ...state, anchor: read.anchor ?? state.anchor });
    more = read.more && read.workouts.length > 0;
  }

  const now = deps.now();
  const today = localDay(now);
  const from = state.metricsUntil
    ? localDay(
        new Date(
          new Date(`${state.metricsUntil}T12:00:00`).getTime() -
            METRICS_OVERLAP_DAYS * DAY_MS,
        ),
      )
    : localDay(new Date(state.since));
  const { metrics } = await deps.plugin.readDailyMetrics({ from, to: today });
  for (let i = 0; i < metrics.length; i += METRICS_PER_REQUEST) {
    await deps.uploadMetrics({
      metrics: metrics.slice(i, i + METRICS_PER_REQUEST),
    });
  }
  result.metrics = metrics.length;
  save({ ...state, metricsUntil: today, lastSyncAt: now.toISOString() });
  return result;
}

/** Syncs and refreshes what the new data changes: calendar, load, metrics */
export async function runAppleHealthSync(
  userId: number,
  queryClient: QueryClient,
) {
  const result = await syncAppleHealth(
    userId,
    (sport) => sportTypeLabelMap[sport],
  );
  if (result && (result.imported || result.metrics))
    await queryClient.invalidateQueries();
  return result;
}
