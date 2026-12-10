import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { CoachSearchAPI } from './coach-search.api';

const coachSearchKey = ['coach-search'] as const;

export const useCoachSearchQuery = ({ enabled }: { enabled: boolean }) =>
  useQuery({
    queryKey: coachSearchKey,
    queryFn: CoachSearchAPI.get,
    enabled,
  });

export const useSubmitCoachSearchMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: CoachSearchAPI.submit,
    onSuccess: (saved) => queryClient.setQueryData(coachSearchKey, saved),
  });
};
