import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { athleteKeys } from '../athlete/athlete.keys';
import { eventKeys } from '../event/event.keys';
import { statisticsKeys } from '../statistics/statistics.keys';
import { trainingLoadKeys } from '../training-load/training-load.keys';
import { trainingZoneKeys } from '../training-zone/training-zone.keys';
import { userKeys } from '../user/user.keys';
import { invalidateMetricDependentQueries, metricKeys } from './metric.keys';

describe('metric dependent cache refresh', () => {
  it('refreshes inactive metrics and derived data even when refetch-on-mount is off', async () => {
    const cache = new QueryClient({
      defaultOptions: {
        queries: { staleTime: Infinity, refetchOnMount: false, retry: false },
      },
    });
    const keys = [
      metricKeys.getMetrics,
      metricKeys.getLatestMetrics,
      metricKeys.getMetricHistory,
      metricKeys.calculateMetric,
      statisticsKeys.recovery,
      statisticsKeys.load,
      trainingLoadKeys.getDailyForm,
      trainingZoneKeys.getAllForAthlete,
      athleteKeys.getMyAthlete,
      eventKeys.getEvent,
    ];
    const fetches = keys.map(() =>
      vi.fn().mockResolvedValueOnce('old').mockResolvedValue('new'),
    );
    const unrelated = vi.fn().mockResolvedValue('profile');
    try {
      await Promise.all(
        keys.map((key, index) =>
          cache.fetchQuery({ queryKey: [key, 1], queryFn: fetches[index] }),
        ),
      );
      await cache.fetchQuery({
        queryKey: [userKeys.getMe],
        queryFn: unrelated,
      });
      await invalidateMetricDependentQueries(cache);
      for (const [index, key] of keys.entries()) {
        expect(fetches[index]).toHaveBeenCalledTimes(2);
        expect(cache.getQueryData([key, 1])).toBe('new');
      }
      expect(unrelated).toHaveBeenCalledTimes(1);
    } finally {
      cache.clear();
    }
  });
  it('refreshes raw metrics first and waits for the background recalculation to refresh loads', async () => {
    const cache = new QueryClient({
      defaultOptions: {
        queries: { staleTime: Infinity, refetchOnMount: false, retry: false },
      },
    });
    const raw = vi.fn().mockResolvedValue('metric');
    const load = vi.fn().mockResolvedValue('load');
    try {
      await cache.fetchQuery({
        queryKey: [metricKeys.getLatestMetrics],
        queryFn: raw,
      });
      await cache.fetchQuery({
        queryKey: [trainingLoadKeys.getTrainingLoadMetrics],
        queryFn: load,
      });
      await invalidateMetricDependentQueries(cache, false);
      expect(raw).toHaveBeenCalledTimes(2);
      expect(load).toHaveBeenCalledTimes(1);
      await invalidateMetricDependentQueries(cache);
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      cache.clear();
    }
  });
});
