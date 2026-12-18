import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  AiInsightDto,
  AiInsightStatus,
  LookupAiInsightQuery,
  RequestAiInsightDto,
} from '@openathlete/shared';

import { AiInsightAPI } from './ai-insight.api';
import { aiInsightKeys } from './ai-insight.keys';

/** How often an insight being written is asked for */
const POLL_MS = 2000;

/**
 * The insight kept for a subject. While it is being written, the query
 * follows it until it is ready or failed, so a user who left and came
 * back finds the wait, then the result.
 */
export function useAiInsightQuery(
  subject: LookupAiInsightQuery,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const queryClient = useQueryClient();
  const queryKey = aiInsightKeys.subject(subject);
  return useQuery<AiInsightDto | null>({
    queryKey,
    queryFn: () => {
      const current = queryClient.getQueryData<AiInsightDto | null>(queryKey);
      // By id while pending: the lookup forgets a failure, the id tells it
      return current?.status === AiInsightStatus.PENDING
        ? AiInsightAPI.get(current.aiInsightId)
        : AiInsightAPI.lookup(subject);
    },
    enabled,
    retry: false,
    staleTime: 5 * 60 * 1000,
    refetchInterval: (query) =>
      query.state.data?.status === AiInsightStatus.PENDING ? POLL_MS : false,
  });
}

/** Asks for an insight; its answer becomes the subject's kept insight */
export function useRequestAiInsightMutation(subject: LookupAiInsightQuery) {
  const queryClient = useQueryClient();
  return useMutation<AiInsightDto, Error, RequestAiInsightDto>({
    mutationFn: AiInsightAPI.request,
    onSuccess: (insight) =>
      queryClient.setQueryData(aiInsightKeys.subject(subject), insight),
  });
}
