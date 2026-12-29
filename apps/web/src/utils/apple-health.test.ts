// @vitest-environment jsdom
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SPORT_TYPE } from '@openathlete/shared';

import {
  AppleHealthDeps,
  AppleHealthWorkout,
  disconnectAppleHealth,
  readAppleHealthState,
  syncAppleHealth,
} from './apple-health';

const USER = 42;
const workout = (id: string): AppleHealthWorkout => ({
  id,
  sport: SPORT_TYPE.RUNNING,
  startDate: '2026-12-01T07:00:00Z',
  endDate: '2026-12-01T08:00:00Z',
  source: 'Workout',
  tcx: '<TrainingCenterDatabase/>',
});
const refused = (status: number) =>
  new AxiosError('refused', String(status), undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: {},
  });

function deps(overrides: Partial<AppleHealthDeps> = {}): AppleHealthDeps {
  return {
    plugin: {
      readWorkouts: vi.fn().mockResolvedValue({
        workouts: [],
        anchor: null,
        more: false,
      }),
      readDailyMetrics: vi.fn().mockResolvedValue({ metrics: [] }),
    },
    uploadWorkout: vi.fn().mockResolvedValue({ alreadyImported: false }),
    uploadMetrics: vi.fn().mockResolvedValue({}),
    workoutName: () => 'Run',
    now: () => new Date('2026-12-08T10:00:00'),
    ...overrides,
  };
}

const connect = (state: object) =>
  localStorage.setItem(
    `apple_health::${USER}`,
    JSON.stringify({ since: '2026-11-08T10:00:00.000Z', ...state }),
  );

describe('syncAppleHealth', () => {
  beforeEach(() => localStorage.clear());

  it('does nothing for an account not connected on this phone', async () => {
    const d = deps();
    expect(await syncAppleHealth(USER, () => 'Run', d)).toBeNull();
    expect(d.plugin.readWorkouts).not.toHaveBeenCalled();
  });

  it('sends each workout, skips the refused ones and keeps the anchor', async () => {
    connect({});
    const readWorkouts = vi
      .fn()
      .mockResolvedValueOnce({
        workouts: [workout('a'), workout('b')],
        anchor: 'A1',
        more: true,
      })
      .mockResolvedValueOnce({
        workouts: [workout('c')],
        anchor: 'A2',
        more: false,
      });
    const uploadWorkout = vi
      .fn()
      .mockResolvedValueOnce({ alreadyImported: false })
      // Already synced from Strava
      .mockRejectedValueOnce(refused(409))
      .mockResolvedValueOnce({ alreadyImported: true });
    const d = deps({
      plugin: { ...deps().plugin, readWorkouts },
      uploadWorkout,
    });

    const result = await syncAppleHealth(USER, () => 'Run', d);

    expect(result).toEqual({ imported: 1, metrics: 0 });
    expect(readWorkouts).toHaveBeenLastCalledWith({
      anchor: 'A1',
      since: '2026-11-08T10:00:00.000Z',
      limit: 10,
    });
    expect(readAppleHealthState(USER)).toMatchObject({
      anchor: 'A2',
      metricsUntil: '2026-12-08',
    });
  });

  it('stops without moving the anchor when the server cannot be reached', async () => {
    connect({ anchor: 'OLD' });
    const d = deps({
      plugin: {
        ...deps().plugin,
        readWorkouts: vi.fn().mockResolvedValue({
          workouts: [workout('a')],
          anchor: 'NEW',
          more: false,
        }),
      },
      uploadWorkout: vi.fn().mockRejectedValue(new AxiosError('offline')),
    });

    await expect(syncAppleHealth(USER, () => 'Run', d)).rejects.toThrow();
    expect(readAppleHealthState(USER)?.anchor).toBe('OLD');
  });

  it('reads the same days again when Health could not be read', async () => {
    connect({ anchor: 'OLD', metricsUntil: '2026-12-01' });
    const d = deps({
      plugin: {
        ...deps().plugin,
        readDailyMetrics: vi.fn().mockRejectedValue(new Error('READ_FAILED')),
      },
    });

    await expect(syncAppleHealth(USER, () => 'Run', d)).rejects.toThrow();
    expect(d.uploadMetrics).not.toHaveBeenCalled();
    expect(readAppleHealthState(USER)?.metricsUntil).toBe('2026-12-01');
  });

  it('reads the last nights again, in requests of 2,000 values', async () => {
    connect({ metricsUntil: '2026-12-07' });
    const metrics = Array.from({ length: 2500 }, () => ({
      type: 'HR_REST' as const,
      date: '2026-12-07',
      value: 50,
    }));
    const d = deps({
      plugin: {
        ...deps().plugin,
        readDailyMetrics: vi.fn().mockResolvedValue({ metrics }),
      },
    });

    await syncAppleHealth(USER, () => 'Run', d);

    expect(d.plugin.readDailyMetrics).toHaveBeenCalledWith({
      from: '2026-12-05',
      to: '2026-12-08',
    });
    expect(
      vi.mocked(d.uploadMetrics).mock.calls.map(([dto]) => dto.metrics.length),
    ).toEqual([2000, 500]);
  });

  it('stays disconnected when disconnected during a sync', async () => {
    connect({});
    let release!: () => void;
    const d = deps({
      plugin: {
        ...deps().plugin,
        readWorkouts: () =>
          new Promise((resolve) => {
            release = () => resolve({ workouts: [], anchor: 'A', more: false });
          }),
      },
    });

    const sync = syncAppleHealth(USER, () => 'Run', d);
    disconnectAppleHealth(USER);
    release();
    await sync;

    expect(readAppleHealthState(USER)).toBeNull();
  });
});
