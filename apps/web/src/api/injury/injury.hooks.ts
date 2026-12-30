import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { CreateInjuryDto, UpdateInjuryDto } from '@openathlete/shared';

import { InjuryAPI } from './injury.api';

export const injuryKeys = {
  getInjuries: 'injuries',
} as const;

export function useGetInjuriesQuery(athleteId?: number) {
  return useQuery({
    queryKey: [injuryKeys.getInjuries, athleteId],
    queryFn: () => InjuryAPI.getInjuries(athleteId),
  });
}

/** One list per athlete: every write invalidates them all */
export function useCreateInjuryMutation(athleteId?: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateInjuryDto) =>
      InjuryAPI.createInjury(body, athleteId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: [injuryKeys.getInjuries],
      });
    },
  });
}

export function useUpdateInjuryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      athleteInjuryId,
      body,
    }: {
      athleteInjuryId: number;
      body: UpdateInjuryDto;
    }) => InjuryAPI.updateInjury(athleteInjuryId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: [injuryKeys.getInjuries],
      });
    },
  });
}

export function useDeleteInjuryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (athleteInjuryId: number) =>
      InjuryAPI.deleteInjury(athleteInjuryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: [injuryKeys.getInjuries],
      });
    },
  });
}
