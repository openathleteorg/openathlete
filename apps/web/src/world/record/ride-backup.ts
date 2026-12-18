import type { RideState } from '../ride/ride-sim';
import type { ErgSessionState } from '../workout/erg-session';
import type { RecorderSnapshot } from './recorder';

/**
 * The ride under way, written down as it goes: a tab that crashes, a phone
 * that kills the app in the background, a battery gone flat, and the ride
 * is still there when World opens again, to take up or to save.
 */
export interface RideBackup {
  version: typeof VERSION;
  /** ms since the epoch */
  savedAt: number;
  routeId: string;
  /** The planned session ridden, or null for a free ride */
  eventId: number | null;
  /** The rider ended it: only the summary was left to see */
  ended: boolean;
  ride: RideState;
  session: ErgSessionState | null;
  /** s with a target and s on it so far, for a session */
  tally: { targetS: number; inBandS: number } | null;
  recorder: RecorderSnapshot;
}

const VERSION = 1;
/** Older than this, a ride is not offered back */
const KEEP_MS = 7 * 24 * 3600 * 1000;
/** Under this many seconds, nothing worth offering back */
export const MIN_BACKUP_SAMPLES = 60;

export interface BackupStore {
  read(): Promise<unknown>;
  write(value: RideBackup): Promise<void>;
  clear(): Promise<void>;
}

/** Only what this version wrote, recent and long enough, comes back */
export function validBackup(value: unknown, now: number): RideBackup | null {
  if (!value || typeof value !== 'object') return null;
  const backup = value as Partial<RideBackup>;
  if (backup.version !== VERSION) return null;
  if (typeof backup.savedAt !== 'number' || now - backup.savedAt > KEEP_MS)
    return null;
  if (typeof backup.routeId !== 'string' || !backup.ride) return null;
  const samples = backup.recorder?.samples;
  if (!Array.isArray(samples) || samples.length < MIN_BACKUP_SAMPLES)
    return null;
  return backup as RideBackup;
}

const DB = 'openathlete-world';
const STORE = 'ride';
const KEY = 'current';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function run<T>(
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = act(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(request.result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

/**
 * IndexedDB, not localStorage: three hours of samples weigh a few MB, past
 * what localStorage holds on some phones. A browser without it (private
 * modes of old Safari) rides on, unsaved.
 */
export const indexedDbStore: BackupStore = {
  read: () =>
    typeof indexedDB === 'undefined'
      ? Promise.resolve(null)
      : run('readonly', (store) => store.get(KEY)),
  write: (value) =>
    typeof indexedDB === 'undefined'
      ? Promise.resolve()
      : run('readwrite', (store) => store.put(value, KEY)).then(() => {}),
  clear: () =>
    typeof indexedDB === 'undefined'
      ? Promise.resolve()
      : run('readwrite', (store) => store.delete(KEY)).then(() => {}),
};

export class RideBackups {
  /** One write at a time; a newer one waiting replaces the older */
  private writing: Promise<void> | null = null;
  private next: RideBackup | null = null;

  constructor(
    private readonly store: BackupStore = indexedDbStore,
    private readonly now: () => number = Date.now,
  ) {}

  async load(): Promise<RideBackup | null> {
    try {
      return validBackup(await this.store.read(), this.now());
    } catch {
      return null;
    }
  }

  save(backup: Omit<RideBackup, 'version' | 'savedAt'>) {
    this.next = { ...backup, version: VERSION, savedAt: this.now() };
    this.writing ??= this.drain();
    return this.writing;
  }

  private async drain() {
    while (this.next) {
      const value = this.next;
      this.next = null;
      await this.store.write(value).catch(() => {});
    }
    this.writing = null;
  }

  async clear() {
    this.next = null;
    await this.writing;
    await this.store.clear().catch(() => {});
  }
}

export const rideBackups = new RideBackups();
