import {
  MutationOptions,
  QueryOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { METRIC_TYPE } from '@openathlete/shared';

import { MetricAPI } from './metric.api';
import { invalidateMetricDependentQueries, metricKeys } from './metric.keys';

export const useGetMetricsQuery = (
  type?: METRIC_TYPE,
  athleteId?: number,
  from?: string,
  opt?: QueryOptions<Awaited<ReturnType<typeof MetricAPI.getMetrics>>>,
) => {
  return useQuery({
    ...opt,
    queryKey: [metricKeys.getMetrics, type, athleteId, from],
    queryFn: () => MetricAPI.getMetrics(type, athleteId, from),
  });
};

export const useSleepNightQuery = (athleteId?: number, date?: string) =>
  useQuery({
    queryKey: [metricKeys.sleepNight, athleteId, date],
    queryFn: () => MetricAPI.getSleepNight(athleteId, date),
  });

export const useGetLatestMetricsQuery = (
  athleteId?: number,
  opt?: Omit<
    UseQueryOptions<Awaited<ReturnType<typeof MetricAPI.getLatestMetrics>>>,
    'queryKey' | 'queryFn'
  >,
) => {
  return useQuery({
    ...opt,
    queryKey: [metricKeys.getLatestMetrics, athleteId],
    queryFn: () => MetricAPI.getLatestMetrics(athleteId),
  });
};

export const useGetRecentlyUpdatedMetricsQuery = (athleteId?: number) =>
  useQuery({
    queryKey: [metricKeys.getRecentlyUpdatedMetrics, athleteId],
    queryFn: () => MetricAPI.getRecentlyUpdatedMetrics(athleteId),
  });

export const useHeartRateSuggestionQuery = (
  athleteId: number | undefined,
  enabled: boolean,
) =>
  useQuery({
    queryKey: [metricKeys.heartRateSuggestion, athleteId],
    queryFn: () => MetricAPI.heartRateSuggestion(athleteId),
    enabled,
  });

export const useGetMetricHistoryQuery = (
  type: METRIC_TYPE,
  athleteId?: number,
  opt?: QueryOptions<Awaited<ReturnType<typeof MetricAPI.getMetricHistory>>>,
) => {
  return useQuery({
    ...opt,
    queryKey: [metricKeys.getMetricHistory, type, athleteId],
    queryFn: () => MetricAPI.getMetricHistory(type, athleteId),
  });
};

export const useCalculateMetricQuery = (
  type: METRIC_TYPE,
  athleteId?: number,
  opt?: QueryOptions<Awaited<ReturnType<typeof MetricAPI.calculateMetric>>>,
) => {
  return useQuery({
    ...opt,
    queryKey: [metricKeys.calculateMetric, type, athleteId],
    queryFn: () => MetricAPI.calculateMetric(type, athleteId),
  });
};

export const useCreateMetricMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof MetricAPI.createMetric>>,
    Error,
    {
      body: Parameters<typeof MetricAPI.createMetric>[0];
      athleteId?: number;
    }
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: ({ body, athleteId }) =>
      MetricAPI.createMetric(body, athleteId),
    onSuccess: () => {
      void invalidateMetricDependentQueries(queryClient);
    },
  });
};

export const useUpdateMetricMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof MetricAPI.updateMetric>>,
    Error,
    Parameters<typeof MetricAPI.updateMetric>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: MetricAPI.updateMetric,
    onSuccess: () => {
      void invalidateMetricDependentQueries(queryClient);
    },
  });
};

export const useDeleteMetricMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof MetricAPI.deleteMetric>>,
    Error,
    {
      id: number;
      athleteId?: number;
    }
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: ({ id, athleteId }) => MetricAPI.deleteMetric(id, athleteId),
    onSuccess: () => {
      void invalidateMetricDependentQueries(queryClient);
    },
  });
};
