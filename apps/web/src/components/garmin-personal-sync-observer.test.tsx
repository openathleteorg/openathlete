// @vitest-environment jsdom
import { GarminPersonalAPI } from '@/api/garmin-personal/garmin-personal.api';
import { garminPersonalKeys } from '@/api/garmin-personal/garmin-personal.keys';
import { metricKeys } from '@/api/metric/metric.keys';
import { trainingLoadKeys } from '@/api/training-load/training-load.keys';
import {
  QueryClient,
  QueryClientProvider,
  focusManager,
} from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GarminPersonalMetricsStatus } from '@openathlete/shared';

import { GarminPersonalSyncObserver } from './garmin-personal-sync-observer';

const state = vi.hoisted(() => ({ enabled: true }));
vi.mock('@/api/user', () => ({
  useGetMeQuery: () => ({ data: { userId: 1, roles: ['ATHLETE'] } }),
}));
vi.mock('@/api/instance', () => ({
  useInstanceInfoQuery: () => ({ data: { garminPersonalApi: state.enabled } }),
}));
vi.mock('@/api/garmin-personal/garmin-personal.api', () => ({
  GarminPersonalAPI: { status: vi.fn(), metricsStatus: vi.fn() },
}));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
const running: GarminPersonalMetricsStatus = {
  batchId: 'batch-1',
  recalculating: false,
  status: 'running',
  startDate: '2026-12-01',
  endDate: '2026-12-01',
  days: 1,
  completed: 0,
  failed: 0,
  error: null,
  result: { imported: 0, updated: 0, preserved: 0, missing: 0, warnings: [] },
  tasks: [],
};

describe('Garmin import observer outside Settings', () => {
  let cache: QueryClient;
  let root: Root;
  beforeEach(() => {
    vi.resetAllMocks();
    state.enabled = true;
    cache = new QueryClient({
      defaultOptions: {
        queries: { staleTime: Infinity, refetchOnMount: false, retry: false },
      },
    });
    root = createRoot(document.createElement('div'));
    vi.mocked(GarminPersonalAPI.status).mockResolvedValue({
      connected: true,
      preferences: { metrics: true, activities: false, automatic: false },
      status: 'idle',
      error: null,
      result: null,
      lastSyncedAt: null,
    });
    vi.mocked(GarminPersonalAPI.metricsStatus).mockResolvedValue(running);
  });
  afterEach(() => {
    act(() => root.unmount());
    cache.clear();
  });
  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={cache}>
          <GarminPersonalSyncObserver />
        </QueryClientProvider>,
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };
  it('updates an inactive metrics screen, then derived loads when the worker finishes', async () => {
    const raw = vi.fn().mockResolvedValue('metric');
    const load = vi.fn().mockResolvedValue('load');
    await cache.fetchQuery({
      queryKey: [metricKeys.getLatestMetrics, 1],
      queryFn: raw,
    });
    await cache.fetchQuery({
      queryKey: [trainingLoadKeys.getTrainingLoadMetrics, 1],
      queryFn: load,
    });
    await render();
    await vi.waitFor(async () => {
      await render();
      expect(GarminPersonalAPI.metricsStatus).toHaveBeenCalled();
    });
    await act(async () => {
      cache.setQueryData(garminPersonalKeys.metricsStatus(1), {
        ...running,
        status: 'completed',
        completed: 1,
        recalculating: true,
        result: { ...running.result, imported: 6 },
      });
    });
    await vi.waitFor(() => expect(raw).toHaveBeenCalledTimes(2));
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => {
      cache.setQueryData(garminPersonalKeys.metricsStatus(1), {
        ...running,
        status: 'completed',
        completed: 1,
        recalculating: false,
        result: { ...running.result, imported: 6 },
      });
    });
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    // A new batch with the same dates/counts must also invalidate cached results.
    await act(async () => {
      cache.setQueryData(garminPersonalKeys.metricsStatus(1), {
        ...running,
        batchId: 'batch-2',
        status: 'completed',
        completed: 1,
        result: { ...running.result, imported: 6 },
      });
    });
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(3));
  });
  it('polls idle wellness on the dashboard every five minutes and active imports every three seconds', async () => {
    vi.useFakeTimers();
    focusManager.setFocused(true);
    try {
      const completed = {
        ...running,
        status: 'completed' as const,
        completed: 1,
      };
      vi.mocked(GarminPersonalAPI.metricsStatus).mockResolvedValue(completed);
      await act(async () => {
        root.render(
          <QueryClientProvider client={cache}>
            <GarminPersonalSyncObserver />
          </QueryClientProvider>,
        );
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(GarminPersonalAPI.metricsStatus).toHaveBeenCalledTimes(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(GarminPersonalAPI.metricsStatus).toHaveBeenCalledTimes(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(240_000);
      });
      expect(GarminPersonalAPI.metricsStatus).toHaveBeenCalledTimes(2);
      vi.mocked(GarminPersonalAPI.metricsStatus).mockResolvedValue(running);
      await act(async () => {
        cache.setQueryData(garminPersonalKeys.metricsStatus(1), running);
        await vi.advanceTimersByTimeAsync(10);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(GarminPersonalAPI.metricsStatus).toHaveBeenCalledTimes(3);
    } finally {
      focusManager.setFocused(undefined);
      vi.useRealTimers();
    }
  });
  it('does not call personal endpoints when the instance has the feature disabled', async () => {
    state.enabled = false;
    await render();
    expect(GarminPersonalAPI.status).not.toHaveBeenCalled();
    expect(GarminPersonalAPI.metricsStatus).not.toHaveBeenCalled();
  });
});
