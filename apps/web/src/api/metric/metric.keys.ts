import type { Query, QueryClient } from '@tanstack/react-query';

import { athleteKeys } from '../athlete/athlete.keys';
import { eventKeys } from '../event/event.keys';
import { statisticsKeys } from '../statistics/statistics.keys';
import { trainingLoadKeys } from '../training-load/training-load.keys';
import { trainingZoneKeys } from '../training-zone/training-zone.keys';

export const metricKeys = {
  root: 'MetricAPI',
  getMetrics: 'MetricAPI.getMetrics',
  getLatestMetrics: 'MetricAPI.getLatestMetrics',
  getRecentlyUpdatedMetrics: 'MetricAPI.getRecentlyUpdatedMetrics',
  heartRateSuggestion: 'MetricAPI.heartRateSuggestion',
  sleepNight: 'MetricAPI.sleepNight',
  getMetricHistory: 'MetricAPI.getMetricHistory',
  calculateMetric: 'MetricAPI.calculateMetric',
  createMetric: 'MetricAPI.createMetric',
  updateMetric: 'MetricAPI.updateMetric',
  deleteMetric: 'MetricAPI.deleteMetric',
} as const;

/** Refresh inactive data too: this app disables refetch-on-mount globally. */
export const invalidateMetricDependentQueries = (
  cache: QueryClient,
  includeDerived = true,
) => {
  const dependent = ({ queryKey: [key] }: Query) =>
    typeof key === 'string' &&
    (includeDerived ||
      key === metricKeys.root ||
      key.startsWith(metricKeys.root + '.')) &&
    ([
      metricKeys.root,
      statisticsKeys.root,
      trainingLoadKeys.root,
      trainingZoneKeys.root,
    ].some((root) => key === root || key.startsWith(root + '.')) ||
      [
        athleteKeys.getMyAthlete,
        athleteKeys.getGarminData,
        eventKeys.getMyEvents,
        eventKeys.getEvent,
        eventKeys.getEventNormalization,
      ].some((candidate) => candidate === key));
  // Data a mutation wrote with setQueryData, on a screen never opened, has
  // no function to refetch with: drop it, the screen loads it when it opens
  cache.removeQueries({
    predicate: (query) => dependent(query) && !query.options.queryFn,
  });
  return cache.invalidateQueries({ refetchType: 'all', predicate: dependent });
};
