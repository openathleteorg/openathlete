import { useWorldProgressQuery } from '@/api/world/world.hooks';
import { useMemo } from 'react';

/** The badges won, by route id */
export function useBadges() {
  const { data } = useWorldProgressQuery();
  return useMemo(
    () => new Map((data?.badges ?? []).map((b) => [b.routeId, b.earnedAt])),
    [data],
  );
}
