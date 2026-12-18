import { AiInsightKind, Feature, replyDraftSchema } from '@openathlete/shared';

import { useAiInsightFlow } from './use-ai-insight-flow';

/**
 * A coach's reply to an athlete's feedback, drafted by the AI into the
 * message field. The coach reads, edits and sends it: this never sends.
 */
export function useReplyDraft(
  eventId: number,
  onDraft: (text: string) => void,
) {
  return useAiInsightFlow({
    subject: { kind: AiInsightKind.REPLY_DRAFT, eventId },
    feature: Feature.AI_REPLY_DRAFT,
    place: 'reply_draft',
    parse: (result) => replyDraftSchema.safeParse(result).data ?? null,
    // A draft is asked for, never shown on arrival over what the coach types
    resume: false,
    onReady: ({ draft }) => onDraft(draft),
  });
}
