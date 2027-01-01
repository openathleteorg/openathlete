import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { DeviceAccessAPI } from './device-access.api';
import { deviceAccessKeys } from './device-access.keys';

export function useDeviceAccessQuery() {
  return useQuery({
    queryKey: deviceAccessKeys.all,
    queryFn: DeviceAccessAPI.getDevices,
  });
}

export function useRemoveDeviceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (mcpGrantId: number) =>
      DeviceAccessAPI.removeDevice(mcpGrantId),
    // After a failure too: it may have been removed from somewhere else
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: deviceAccessKeys.all }),
  });
}
