import {
  useAiInsightQuery,
  useRequestAiInsightMutation,
} from '@/api/ai-insight';
import { useAiTaskAvailable } from '@/api/ai-settings';
import { useFeature } from '@/hooks/use-feature';
import { m } from '@/paraglide/messages';
import {
  aiErrorCode,
  aiErrorDetail,
  aiInsightErrorMessage,
} from '@/utils/ai-errors';
import { isAxiosError } from 'axios';
import { useEffect, useRef, useState } from 'react';

import {
  AI_INSIGHT_TASKS,
  AiErrorCode,
  AiInsightDto,
  AiInsightStatus,
  Feature,
  LookupAiInsightQuery,
  RequestAiInsightDto,
} from '@openathlete/shared';

import {
  lockedFeatureOf,
  useFeaturePaywall,
} from '../supporter-perks/feature-paywall';

/** What the user is missing to run AI: AiSetupDialog asks for it */
const SETUP_CODES: (AiErrorCode | null)[] = [
  AiErrorCode.NOT_CONFIGURED,
  AiErrorCode.CONSENT_REQUIRED,
  AiErrorCode.HOSTED_QUOTA_EXCEEDED,
];

export type AiInsightFlowStatus = 'idle' | 'pending' | 'ready' | 'failed';

interface Options<T> {
  subject: LookupAiInsightQuery;
  feature: Feature;
  /** Where the feature is shown (PostHog, via the paywall) */
  place: string;
  /** Reads the result of the kind: an older shape counts as none */
  parse: (result: unknown) => T | null;
  /** Show what was written before, on arrival (default) */
  resume?: boolean;
  /** What was written before shows even under a lock (the demo athlete) */
  readable?: boolean;
  /** Called once when an insight asked for here is ready */
  onReady?: (result: T, insight: AiInsightDto) => void;
}

/**
 * Everything an AI insight needs around it: the lock, the AI set-up, the
 * request, the wait in the background and the failure to explain.
 */
export function useAiInsightFlow<T>({
  subject,
  feature,
  place,
  parse,
  resume = true,
  readable = false,
  onReady,
}: Options<T>) {
  const access = useFeature(feature);
  const paywall = useFeaturePaywall();
  const ai = useAiTaskAvailable(AI_INSIGHT_TASKS[subject.kind]);
  const [setupOpen, setSetupOpen] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  // The request this screen made: its answer is the one to hand over
  const asked = useRef<string | null>(null);

  const query = useAiInsightQuery(subject, {
    enabled: (access.available || readable) && resume,
  });
  const request = useRequestAiInsightMutation(subject);
  const insight = (resume ? query.data : request.data) ?? null;
  // Without resume, the wait is still followed through the shared cache
  const followed = useAiInsightQuery(subject, {
    enabled: !resume && request.data?.status === AiInsightStatus.PENDING,
  });
  const current = (!resume && followed.data) || insight;

  const result =
    current?.status === AiInsightStatus.READY ? parse(current.result) : null;

  const status: AiInsightFlowStatus = request.isPending
    ? 'pending'
    : requestError
      ? 'failed'
      : current?.status === AiInsightStatus.PENDING
        ? 'pending'
        : current?.status === AiInsightStatus.FAILED
          ? 'failed'
          : result
            ? 'ready'
            : 'idle';

  useEffect(() => {
    if (
      result &&
      current &&
      asked.current !== null &&
      asked.current !== current.requestedAt + current.status
    ) {
      asked.current = current.requestedAt + current.status;
      onReady?.(result, current);
    }
    // onReady and result are new at each render: the insight is the signal
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.requestedAt, current?.status]);

  const start = (
    extra: Partial<RequestAiInsightDto> & { refresh?: boolean } = {},
  ) => {
    if (access.locked) {
      paywall.open(feature, place);
      return;
    }
    if (!ai.isLoading && !ai.available) {
      setSetupOpen(true);
      return;
    }
    setRequestError(null);
    asked.current = '';
    request.mutate({ ...subject, ...extra } as RequestAiInsightDto, {
      onError: (error) => {
        const locked = lockedFeatureOf(error);
        if (locked) {
          paywall.open(locked, place);
        } else if (SETUP_CODES.includes(aiErrorCode(error))) {
          setSetupOpen(true);
        } else {
          const code = isAxiosError(error)
            ? ((error.response?.data as { code?: string } | undefined)?.code ??
              null)
            : null;
          setRequestError(
            code ? aiInsightErrorMessage(code) : m.ai_insight_error_failed(),
          );
        }
      },
    });
  };

  return {
    /** Nothing to show: a build that sells nothing, or a hidden teaser */
    hidden: access.hidden,
    locked: access.locked,
    status,
    insight: current,
    result,
    errorMessage:
      requestError ??
      (status === 'failed'
        ? aiInsightErrorMessage(current?.errorCode ?? null)
        : null),
    errorDetail:
      (!requestError && status === 'failed' && current?.errorDetail) ||
      aiErrorDetail(request.error) ||
      null,
    /** Asks for the insight, or leads to what is missing */
    start,
    /** Writes it again from today's data */
    refresh: () => start({ refresh: true }),
    setup: { open: setupOpen, onOpenChange: setSetupOpen },
    feature,
    place,
  };
}

export type AiInsightFlow<T> = ReturnType<typeof useAiInsightFlow<T>>;
