import {
  keepPreviousData,
  skipToken,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { routingServiceStatusKey } from '../routing-service';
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
  surfaces: (eventId: number) => ['TrainingRouteAPI.getSurfaces', eventId],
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

/** May cost the user a request: asked once, and not again by itself */
export const useRouteSurfacesQuery = (eventId: number, enabled: boolean) => {
  const queryClient = useQueryClient();
  return useQuery({
    queryFn: () =>
      TrainingRouteAPI.getSurfaces(eventId).finally(
        () =>
          void queryClient.invalidateQueries({
            queryKey: routingServiceStatusKey,
          }),
      ),
    queryKey: trainingRouteKeys.surfaces(eventId),
    enabled,
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
};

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
    onSuccess: (route, { eventId }) => {
      queryClient.setQueryData(trainingRouteKeys.route(eventId), route);
      // Those of the route before
      void queryClient.resetQueries({
        queryKey: trainingRouteKeys.surfaces(eventId),
      });
    },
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
