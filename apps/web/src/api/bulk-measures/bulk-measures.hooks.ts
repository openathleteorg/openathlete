import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { SaveBulkMeasuresDto } from '@openathlete/shared';

import { coachKeys } from '../coach/coach.keys';
import { customMetricKeys } from '../custom-metric/custom-metric.keys';
import { invalidateMetricDependentQueries } from '../metric/metric.keys';
import { BulkMeasuresAPI } from './bulk-measures.api';

export const bulkMeasuresKeys = {
  latest: (keys: string[]) => ['bulk-measures', 'latest', ...keys] as const,
};

export const useBulkLatestQuery = (keys: string[], enabled = true) =>
  useQuery({
    queryKey: bulkMeasuresKeys.latest(keys),
    queryFn: () => BulkMeasuresAPI.latest(keys),
    enabled: enabled && keys.length > 0,
  });

/** Values changed for many athletes: everything that reads them */
const useInvalidate = () => {
  const cache = useQueryClient();
  return () =>
    Promise.all([
      cache.invalidateQueries({ queryKey: ['bulk-measures'] }),
      cache.invalidateQueries({ queryKey: coachKeys.all }),
      cache.invalidateQueries({ queryKey: customMetricKeys.all }),
      invalidateMetricDependentQueries(cache),
    ]);
};

export const useSaveBulkMeasuresMutation = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: SaveBulkMeasuresDto) => BulkMeasuresAPI.save(body),
    onSuccess: invalidate,
  });
};

export const useUndoBulkMeasuresMutation = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (batchId: number) => BulkMeasuresAPI.undo(batchId),
    onSuccess: invalidate,
  });
};
