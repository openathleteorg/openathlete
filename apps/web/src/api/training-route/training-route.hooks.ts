import {
  keepPreviousData,
  skipToken,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import {
  type RouteFilters,
  type RunOwner,
  TrainingRouteAPI,
} from './training-route.api';

const trainingRouteKeys = {
  route: (eventId: number | undefined) => [
    'TrainingRouteAPI.getRoute',
    eventId,
  ],
  candidates: (owner: RunOwner, filters: RouteFilters) => [
    'TrainingRouteAPI.getCandidates',
    owner,
    filters,
  ],
};

export const useGetTrainingRouteQuery = (eventId: number | undefined) =>
  useQuery({
    queryFn:
      eventId === undefined
        ? skipToken
        : () => TrainingRouteAPI.getRoute(eventId),
    queryKey: trainingRouteKeys.route(eventId),
  });

export const useRouteCandidatesQuery = (
  owner: RunOwner,
  filters: RouteFilters,
) =>
  useInfiniteQuery({
    queryFn: ({ pageParam }) =>
      TrainingRouteAPI.getCandidates(owner, filters, pageParam),
    queryKey: trainingRouteKeys.candidates(owner, filters),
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
