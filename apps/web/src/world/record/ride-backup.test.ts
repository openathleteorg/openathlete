import { describe, expect, it } from 'vitest';

import { initialRide } from '../ride/ride-sim';
import { RideRecorder } from './recorder';
import {
  type BackupStore,
  MIN_BACKUP_SAMPLES,
  type RideBackup,
  RideBackups,
  validBackup,
} from './ride-backup';
import { summarize } from './summary';

const START = Date.UTC(2026, 10, 22, 17, 0, 0);

function memoryStore() {
  let value: unknown = null;
  const writes: RideBackup[] = [];
  const store: BackupStore & { writes: RideBackup[] } = {
    writes,
    read: async () => value,
    write: async (next) => {
      writes.push(next);
      value = next;
      // A real write takes a while: later saves come in meanwhile
      await Promise.resolve();
    },
    clear: async () => {
      value = null;
    },
  };
  return store;
}

/** A recorder ridden for `seconds` at 200 W, on a clock it shares */
function ridden(seconds: number) {
  const clock = { now: START };
  const recorder = new RideRecorder(() => clock.now);
  for (let t = 1; t <= seconds; t++) {
    clock.now += 1000;
    recorder.update(t, {
      powerW: 200,
      cadenceRpm: 90,
      heartRateBpm: 140,
      speedMs: 9,
      distanceM: t * 9,
      altitudeM: 10,
    });
  }
  return { recorder, clock };
}

const backupOf = (recorder: RideRecorder, ended = false) => ({
  routeId: 'island-tour',
  eventId: null,
  ended,
  ride: { ...initialRide(), elapsedS: recorder.sampleCount },
  session: null,
  tally: null,
  recorder: recorder.snapshot(),
});

describe('RideRecorder.restore', () => {
  it('goes on from the last second, the time it was gone a pause', () => {
    const { recorder, clock } = ridden(120);
    const snapshot = recorder.snapshot();

    // The app is gone ten minutes, then the ride goes on for a minute
    clock.now += 10 * 60 * 1000;
    const restored = RideRecorder.restore(snapshot, () => clock.now);
    for (let t = 121; t <= 180; t++) {
      clock.now += 1000;
      restored.update(t, {
        powerW: 300,
        cadenceRpm: 90,
        heartRateBpm: 150,
        speedMs: 10,
        distanceM: 1080 + (t - 120) * 10,
        altitudeM: 10,
      });
    }
    const record = restored.finish();
    expect(record.samples).toHaveLength(180);
    expect(record.startedAt).toBe(START + 1000);
    expect(record.pauses).toEqual([
      { from: START + 120_000, to: START + 120_000 + 600_000 },
    ]);
    const summary = summarize(record);
    // Ridden three minutes, the ten away not counted
    expect(summary.timerS).toBe(180);
  });

  it('takes the rider’s own pause as the start of the gap', () => {
    const { recorder, clock } = ridden(90);
    clock.now += 5000;
    recorder.pause();
    const snapshot = recorder.snapshot();
    clock.now += 60_000;
    const record = RideRecorder.restore(snapshot, () => clock.now).finish();
    expect(record.pauses).toEqual([
      { from: START + 95_000, to: START + 155_000 },
    ]);
  });

  it('leaves the recorder it copies as it was', () => {
    const { recorder } = ridden(5);
    const snapshot = recorder.snapshot();
    snapshot.samples.pop();
    expect(recorder.sampleCount).toBe(5);
  });
});

describe('RideBackups', () => {
  it('writes the latest, and offers it back', async () => {
    const store = memoryStore();
    const backups = new RideBackups(store, () => START);
    const { recorder } = ridden(MIN_BACKUP_SAMPLES + 10);
    await backups.save(backupOf(recorder));
    const loaded = await backups.load();
    expect(loaded?.recorder.samples).toHaveLength(MIN_BACKUP_SAMPLES + 10);
    expect(loaded?.savedAt).toBe(START);
    await backups.clear();
    expect(await backups.load()).toBeNull();
  });

  it('writes one at a time, a newer one replacing those waiting', async () => {
    const store = memoryStore();
    const backups = new RideBackups(store, () => START);
    const { recorder } = ridden(MIN_BACKUP_SAMPLES);
    void backups.save({ ...backupOf(recorder), routeId: 'a' });
    void backups.save({ ...backupOf(recorder), routeId: 'b' });
    await backups.save({ ...backupOf(recorder), routeId: 'c' });
    expect(store.writes.map((w) => w.routeId)).toEqual(['a', 'c']);
  });

  it('does not offer back a short, old, or foreign ride', () => {
    const { recorder } = ridden(MIN_BACKUP_SAMPLES);
    const good = { ...backupOf(recorder), version: 1 as const, savedAt: START };
    expect(validBackup(good, START)).not.toBeNull();
    expect(validBackup(good, START + 8 * 24 * 3600 * 1000)).toBeNull();
    expect(validBackup({ ...good, version: 2 }, START)).toBeNull();
    expect(
      validBackup(
        { ...good, recorder: { ...good.recorder, samples: [] } },
        START,
      ),
    ).toBeNull();
    expect(validBackup('nonsense', START)).toBeNull();
  });

  it('rides on when the store fails', async () => {
    const backups = new RideBackups(
      {
        read: () => Promise.reject(new Error('no IndexedDB')),
        write: () => Promise.reject(new Error('quota')),
        clear: () => Promise.reject(new Error('gone')),
      },
      () => START,
    );
    const { recorder } = ridden(MIN_BACKUP_SAMPLES);
    await expect(backups.save(backupOf(recorder))).resolves.toBeUndefined();
    expect(await backups.load()).toBeNull();
    await expect(backups.clear()).resolves.toBeUndefined();
  });
});
