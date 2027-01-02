import client, { routes } from '@/utils/axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AthleteAiAccessDto } from '@openathlete/shared';

import { coachKeys } from './coach.keys';

const aiAccessKey = [...coachKeys.all, 'ai-access'] as const;

/** The coach's athletes, and who allowed the coach's AI assistant */
export const useAthletesAiAccessQuery = () =>
  useQuery({
    queryKey: aiAccessKey,
    queryFn: async (): Promise<AthleteAiAccessDto[]> =>
      (await client.get(routes.coach.aiAccess)).data,
  });

/** Emails the athlete a request to allow it */
export const useRequestAiAccessMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (athleteId: number): Promise<{ askedAt: string }> =>
      (await client.post(routes.coach.aiAccessRequest(athleteId))).data,
    // After a refusal too: the athlete may have allowed it, or been asked
    // from another device
    onSettled: () => queryClient.invalidateQueries({ queryKey: aiAccessKey }),
  });
};
