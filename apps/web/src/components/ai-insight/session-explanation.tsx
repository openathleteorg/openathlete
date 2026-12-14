import { m } from '@/paraglide/messages';

import {
  AiInsightKind,
  Feature,
  sessionExplanationSchema,
} from '@openathlete/shared';

import {
  AiInsightCallout,
  AiInsightCard,
  AiInsightList,
} from './ai-insight-card';
import { useAiInsightFlow } from './use-ai-insight-flow';

/** "Why this session?": what a planned session is for, on its page */
export function SessionExplanation({
  eventId,
  className,
}: {
  eventId: number;
  className?: string;
}) {
  const flow = useAiInsightFlow({
    subject: { kind: AiInsightKind.SESSION_EXPLANATION, eventId },
    feature: Feature.AI_SESSION_EXPLANATION,
    place: 'session_explanation',
    parse: (result) => sessionExplanationSchema.safeParse(result).data ?? null,
  });

  return (
    <AiInsightCard
      flow={flow}
      className={className}
      title={m.ai_session_explanation_title()}
      description={m.ai_session_explanation_description()}
      cta={m.ai_session_explanation_cta()}
      steps={[
        m.ai_session_explanation_step_read(),
        m.ai_session_explanation_step_place(),
        m.ai_insight_step_write(),
      ]}
    >
      {(explanation) => (
        <>
          <p className="text-pretty">{explanation.purpose}</p>
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              {m.ai_session_explanation_feel()}
            </p>
            <p className="text-pretty">{explanation.feel}</p>
          </div>
          <AiInsightList
            label={m.ai_session_explanation_pitfalls()}
            items={explanation.pitfalls}
          />
          {explanation.tip && (
            <AiInsightCallout
              label={m.ai_session_explanation_tip()}
              text={explanation.tip}
            />
          )}
        </>
      )}
    </AiInsightCard>
  );
}
