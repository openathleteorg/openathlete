import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { WorldProgress } from '@openathlete/shared';

import { WorldAPI } from './world.api';

export const worldKeys = {
  progress: 'WorldAPI.progress',
  leaderboards: 'WorldAPI.leaderboards',
} as const;

export const useWorldProgressQuery = () =>
  useQuery({ queryKey: [worldKeys.progress], queryFn: WorldAPI.progress });

/** Sets the progress the server answered with, everywhere it is shown */
export const useSetWorldProgress = () => {
  const queryClient = useQueryClient();
  return (progress: WorldProgress) =>
    queryClient.setQueryData([worldKeys.progress], progress);
};

export const useWorldStartMutation = () => {
  const set = useSetWorldProgress();
  return useMutation({ mutationFn: WorldAPI.start, onSuccess: set });
};

export const useWorldRenameMutation = () => {
  const set = useSetWorldProgress();
  return useMutation({ mutationFn: WorldAPI.rename, onSuccess: set });
};

export const useWorldPurchaseMutation = () => {
  const set = useSetWorldProgress();
  return useMutation({ mutationFn: WorldAPI.purchase, onSuccess: set });
};

export const useWorldLeaderboardsQuery = (segmentIds: string[]) =>
  useQuery({
    queryKey: [worldKeys.leaderboards, segmentIds.join(',')],
    queryFn: () => WorldAPI.leaderboards(segmentIds),
    enabled: segmentIds.length > 0,
    staleTime: 60_000,
  });
