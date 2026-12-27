import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { RoutingServiceStatusDto } from '@openathlete/shared';

import { RoutingServiceAPI } from './routing-service.api';

export const routingServiceStatusKey = ['RoutingServiceAPI.status'];

export const useRoutingServiceQuery = (enabled = true) =>
  useQuery({
    queryKey: routingServiceStatusKey,
    queryFn: RoutingServiceAPI.status,
    enabled,
  });

/** Every change answers with the connection as it is now */
function useRoutingServiceMutation<TArgs>(
  mutationFn: (args: TArgs) => Promise<RoutingServiceStatusDto>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onMutate: () =>
      queryClient.cancelQueries({ queryKey: routingServiceStatusKey }),
    onSuccess: (status) =>
      queryClient.setQueryData(routingServiceStatusKey, status),
  });
}

export const useSaveRoutingKeyMutation = () =>
  useRoutingServiceMutation(RoutingServiceAPI.save);

export const useRefreshRoutingServiceMutation = () =>
  useRoutingServiceMutation<void>(RoutingServiceAPI.refresh);

export const useRemoveRoutingKeyMutation = () =>
  useRoutingServiceMutation<void>(RoutingServiceAPI.remove);
