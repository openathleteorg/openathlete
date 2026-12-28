import { useQuery } from '@tanstack/react-query';
import { useRef } from 'react';

import {
  GarminPersonalMetricsStatus,
  GarminPersonalStatus,
} from '@openathlete/shared';

import { GarminPersonalAPI } from './garmin-personal.api';
import { garminPersonalKeys } from './garmin-personal.keys';

export function personalPollingInterval(
  status: GarminPersonalStatus['status'] | undefined,
  queuedForMs: number,
  activeUntil?: string | null,
  now = Date.now(),
) {
  if (status === 'running') return 3000;
  if (status === 'queued' && activeUntil) {
    const remaining = Date.parse(activeUntil) - now;
    if (remaining <= 0) return 1000;
    return Math.min(
      queuedForMs < 15000 ? 3000 : 30000,
      Math.max(1000, remaining + 100),
    );
  }
  if (status !== 'queued' || queuedForMs >= 120000) return false;
  return queuedForMs < 15000 ? 3000 : 15000;
}

export function useGarminPersonalStatus(userId: number, enabled = true) {
  const queuedAt = useRef<number | null>(null);
  const query = useQuery({
    queryKey: garminPersonalKeys.status(userId),
    queryFn: GarminPersonalAPI.status,
    enabled,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status !== 'queued') queuedAt.current = null;
      else queuedAt.current ??= Date.now();
      return personalPollingInterval(
        status,
        queuedAt.current === null ? 0 : Date.now() - queuedAt.current,
        query.state.data?.activeUntil,
      );
    },
  });
  return {
    ...query,
    restartPolling: () => {
      queuedAt.current = null;
    },
  };
}

/** Keep active pulls responsive, discover automatic pulls less often in the background. */
export function metricsPollingInterval(
  status:
    Pick<GarminPersonalMetricsStatus, 'status' | 'recalculating'> | undefined,
  background: boolean,
) {
  if (
    status?.recalculating ||
    status?.status === 'queued' ||
    status?.status === 'running'
  )
    return 3000;
  return background ? 5 * 60_000 : 60_000;
}

/** Shared with the dashboard observer, so leaving Settings does not stop a pull. */
export function useGarminPersonalMetricsStatus(
  userId: number,
  enabled: boolean,
  background = false,
) {
  return useQuery({
    queryKey: garminPersonalKeys.metricsStatus(userId),
    queryFn: GarminPersonalAPI.metricsStatus,
    enabled,
    refetchOnMount: 'always',
    refetchOnWindowFocus: background,
    refetchInterval: (query) =>
      metricsPollingInterval(query.state.data, background),
  });
}
