import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { type RouteFilters, TrainingRouteAPI } from './training-route.api';

const trainingRouteKeys = {
  route: (eventId: number) => ['TrainingRouteAPI.getRoute', eventId],
  candidates: (eventId: number, filters: RouteFilters) => [
    'TrainingRouteAPI.getCandidates',
    eventId,
    filters,
  ],
};

export const useGetTrainingRouteQuery = (eventId: number) =>
  useQuery({
    queryFn: () => TrainingRouteAPI.getRoute(eventId),
    queryKey: trainingRouteKeys.route(eventId),
  });

export const useRouteCandidatesQuery = (
  eventId: number,
  filters: RouteFilters,
) =>
  useInfiniteQuery({
    queryFn: ({ pageParam }) =>
      TrainingRouteAPI.getCandidates(eventId, filters, pageParam),
    queryKey: trainingRouteKeys.candidates(eventId, filters),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    // The list stays on screen while a filter is typed
    placeholderData: keepPreviousData,
  });

export const useSetTrainingRouteMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: TrainingRouteAPI.setRoute,
    onSuccess: (route, { eventId }) =>
      queryClient.setQueryData(trainingRouteKeys.route(eventId), route),
  });
};

export const useRemoveTrainingRouteMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: TrainingRouteAPI.removeRoute,
    onSuccess: (_, eventId) =>
      queryClient.setQueryData(trainingRouteKeys.route(eventId), null),
  });
};
