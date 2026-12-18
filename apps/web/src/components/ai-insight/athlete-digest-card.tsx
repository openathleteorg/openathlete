import { useIsDemoAthlete } from '@/hooks/use-coach-feature';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';

import {
  AiInsightKind,
  Feature,
  athleteDigestResultSchema,
} from '@openathlete/shared';

import { AiInsightCard, AiInsightList } from './ai-insight-card';
import { useAiInsightFlow } from './use-ai-insight-flow';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(getDateLocale(getLocale()), {
    day: 'numeric',
    month: 'short',
  });

/**
 * What happened for an athlete since the coach's last digest, on the
 * athlete's page. Asked for by the coach, kept until they ask again.
 */
export function AthleteDigestCard({
  athleteId,
  className,
}: {
  athleteId: number;
  className?: string;
}) {
  // The demo athlete comes with a digest written in advance: an example of
  // the tool, shown under its lock
  const demo = useIsDemoAthlete(athleteId);
  const flow = useAiInsightFlow({
    subject: { kind: AiInsightKind.ATHLETE_DIGEST, athleteId },
    feature: Feature.AI_ATHLETE_DIGEST,
    place: 'athlete_digest',
    readable: demo,
    parse: (result) => athleteDigestResultSchema.safeParse(result).data ?? null,
  });

  return (
    <AiInsightCard
      flow={flow}
      className={className}
      title={m.ai_athlete_digest_title()}
      description={m.ai_athlete_digest_description()}
      cta={m.ai_athlete_digest_cta()}
      steps={[
        m.ai_athlete_digest_step_read(),
        m.ai_athlete_digest_step_words(),
        m.ai_insight_step_write(),
      ]}
      footnote={(digest) =>
        m.ai_athlete_digest_period({
          since: day(digest.since),
          until: day(digest.until),
        })
      }
    >
      {(digest) => (
        <>
          <p className="font-medium text-pretty">{digest.headline}</p>
          <AiInsightList
            label={m.ai_athlete_digest_highlights()}
            items={digest.highlights}
          />
          <AiInsightList
            label={m.ai_athlete_digest_watch()}
            items={digest.watch}
          />
          <AiInsightList
            label={m.ai_athlete_digest_actions()}
            items={digest.actions}
          />
        </>
      )}
    </AiInsightCard>
  );
}
