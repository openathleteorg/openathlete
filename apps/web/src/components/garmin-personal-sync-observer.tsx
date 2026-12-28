import {
  useGarminPersonalMetricsStatus,
  useGarminPersonalStatus,
} from '@/api/garmin-personal/garmin-personal.hooks';
import { useInstanceInfoQuery } from '@/api/instance';
import { invalidateMetricDependentQueries } from '@/api/metric/metric.keys';
import { useGetMeQuery } from '@/api/user';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

/** Background imports outlive the settings screen on both desktop and mobile. */
export function GarminPersonalSyncObserver() {
  const { data: user } = useGetMeQuery();
  const { data: instance } = useInstanceInfoQuery();
  return user?.roles?.includes('ATHLETE') && instance?.garminPersonalApi ? (
    <ObserveMetrics key={user.userId} userId={user.userId} />
  ) : null;
}

function ObserveMetrics({ userId }: { userId: number }) {
  const cache = useQueryClient();
  const { data: connection } = useGarminPersonalStatus(userId);
  const { data } = useGarminPersonalMetricsStatus(
    userId,
    connection?.connected === true && connection.preferences.metrics === true,
    true,
  );
  useEffect(() => {
    if (data && ['completed', 'partial'].includes(data.status))
      void invalidateMetricDependentQueries(cache, !data.recalculating);
  }, [cache, data]);
  return null;
}
