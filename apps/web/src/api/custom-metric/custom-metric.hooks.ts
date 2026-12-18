import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  CreateCustomMetricDto,
  SaveCustomMetricValueDto,
  UpdateCustomMetricDto,
} from '@openathlete/shared';

import { coachKeys } from '../coach/coach.keys';
import { CustomMetricAPI } from './custom-metric.api';
import { customMetricKeys } from './custom-metric.keys';

export const useCustomMetricsQuery = (enabled = true) =>
  useQuery({
    queryKey: customMetricKeys.list,
    queryFn: CustomMetricAPI.list,
    enabled,
  });

export const useOwnCustomMetricsQuery = (enabled = true) =>
  useQuery({
    queryKey: customMetricKeys.own,
    queryFn: CustomMetricAPI.listOwn,
    enabled,
  });

/** A measure or its values changed: lists, dashboard columns and states */
const useInvalidate = () => {
  const cache = useQueryClient();
  return () =>
    Promise.all([
      cache.invalidateQueries({ queryKey: customMetricKeys.all }),
      cache.invalidateQueries({ queryKey: coachKeys.all }),
    ]);
};

export const useCreateCustomMetricMutation = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: CreateCustomMetricDto) => CustomMetricAPI.create(body),
    onSuccess: invalidate,
  });
};

export const useUpdateCustomMetricMutation = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({
      customMetricId,
      body,
    }: {
      customMetricId: number;
      body: UpdateCustomMetricDto;
    }) => CustomMetricAPI.update(customMetricId, body),
    onSuccess: invalidate,
  });
};

export const useDeleteCustomMetricMutation = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (customMetricId: number) =>
      CustomMetricAPI.remove(customMetricId),
    onSuccess: invalidate,
  });
};

export const useSaveOwnCustomValueMutation = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({
      customMetricId,
      body,
    }: {
      customMetricId: number;
      body: SaveCustomMetricValueDto;
    }) => CustomMetricAPI.saveOwnValue(customMetricId, body),
    onSuccess: invalidate,
  });
};

export const useDeleteOwnCustomValueMutation = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({
      customMetricId,
      date,
    }: {
      customMetricId: number;
      date: string;
    }) => CustomMetricAPI.deleteOwnValue(customMetricId, date),
    onSuccess: invalidate,
  });
};
