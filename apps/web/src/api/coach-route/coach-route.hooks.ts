import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { CoachRouteAPI } from './coach-route.api';

const coachRouteKeys = {
  list: ['CoachRouteAPI.list'],
  one: (id: number) => ['CoachRouteAPI.get', id],
};

export const useCoachRoutesQuery = () =>
  useQuery({ queryKey: coachRouteKeys.list, queryFn: CoachRouteAPI.list });

export const useCoachRouteQuery = (id: number) =>
  useQuery({
    queryKey: coachRouteKeys.one(id),
    queryFn: () => CoachRouteAPI.get(id),
  });

function useCoachRouteMutation<TArgs, TResult>(
  mutationFn: (args: TArgs) => Promise<TResult>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: coachRouteKeys.list }),
  });
}

export const useUploadCoachRouteMutation = () =>
  useCoachRouteMutation(CoachRouteAPI.upload);

export const useCreateCoachRouteFromRunMutation = () =>
  useCoachRouteMutation(CoachRouteAPI.createFromRun);

export const useRenameCoachRouteMutation = () =>
  useCoachRouteMutation(CoachRouteAPI.rename);

export const useDeleteCoachRouteMutation = () =>
  useCoachRouteMutation(CoachRouteAPI.remove);
