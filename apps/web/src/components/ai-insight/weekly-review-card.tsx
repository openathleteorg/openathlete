import { m } from '@/paraglide/messages';

import {
  AiInsightKind,
  Feature,
  weeklyReviewSchema,
} from '@openathlete/shared';

import { useDismissed } from '../supporter-perks/use-dismissed';
import {
  AiInsightCallout,
  AiInsightCard,
  AiInsightList,
} from './ai-insight-card';
import { useAiInsightFlow } from './use-ai-insight-flow';

const SUBJECT = { kind: AiInsightKind.WEEKLY_REVIEW } as const;

/**
 * The athlete's week, read by the AI: written on Sunday evening, or when
 * asked. Until then it is an invitation the athlete may close.
 */
export function WeeklyReviewCard({ className }: { className?: string }) {
  const { dismissed, dismiss } = useDismissed('ai-weekly-review');
  const flow = useAiInsightFlow({
    subject: SUBJECT,
    feature: Feature.AI_WEEKLY_REVIEW,
    place: 'weekly_review',
    parse: (result) => weeklyReviewSchema.safeParse(result).data ?? null,
  });
  if (flow.status === 'idle' && dismissed) return null;

  return (
    <AiInsightCard
      flow={flow}
      className={className}
      title={m.ai_weekly_review_title()}
      description={m.ai_weekly_review_description()}
      cta={m.ai_weekly_review_cta()}
      steps={[
        m.ai_weekly_review_step_read(),
        m.ai_weekly_review_step_compare(),
        m.ai_insight_step_write(),
      ]}
      onDismiss={dismiss}
    >
      {(review) => (
        <>
          <p className="font-medium text-pretty">{review.headline}</p>
          <AiInsightList items={review.points} />
          {review.focus && (
            <AiInsightCallout
              label={m.ai_weekly_review_focus()}
              text={review.focus}
            />
          )}
        </>
      )}
    </AiInsightCard>
  );
}
