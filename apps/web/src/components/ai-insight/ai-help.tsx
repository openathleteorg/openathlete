import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { CircleHelp } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Feature } from '@openathlete/shared';

import { FEATURE_TEXTS } from '../supporter-perks/feature-texts';

type AiFeature =
  | Feature.AI_WEEKLY_REVIEW
  | Feature.AI_SESSION_EXPLANATION
  | Feature.AI_PLAN_IMPORT
  | Feature.AI_ATHLETE_DIGEST
  | Feature.AI_COACH_PLAN_PASTE
  | Feature.AI_REPLY_DRAFT
  | Feature.AI_NOTE_SUGGESTIONS
  | Feature.COACH_ASSISTANT;

/** What each AI feature reads, and what it never does */
const HELP: Record<AiFeature, { reads: () => string; never: () => string }> = {
  [Feature.AI_WEEKLY_REVIEW]: {
    reads: m.ai_help_weekly_review_reads,
    never: m.ai_help_weekly_review_never,
  },
  [Feature.AI_SESSION_EXPLANATION]: {
    reads: m.ai_help_session_explanation_reads,
    never: m.ai_help_session_explanation_never,
  },
  [Feature.AI_PLAN_IMPORT]: {
    reads: m.ai_help_plan_import_reads,
    never: m.ai_help_plan_import_never,
  },
  [Feature.AI_ATHLETE_DIGEST]: {
    reads: m.ai_help_athlete_digest_reads,
    never: m.ai_help_athlete_digest_never,
  },
  [Feature.AI_COACH_PLAN_PASTE]: {
    reads: m.ai_help_plan_import_reads,
    never: m.ai_help_plan_import_never,
  },
  [Feature.AI_REPLY_DRAFT]: {
    reads: m.ai_help_reply_draft_reads,
    never: m.ai_help_reply_draft_never,
  },
  [Feature.AI_NOTE_SUGGESTIONS]: {
    reads: m.ai_help_note_suggestions_reads,
    never: m.ai_help_note_suggestions_never,
  },
  [Feature.COACH_ASSISTANT]: {
    reads: m.ai_help_coach_assistant_reads,
    never: m.ai_help_coach_assistant_never,
  },
};

function Entry({ label, text }: { label: string; text: string }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="text-sm text-pretty">{text}</dd>
    </div>
  );
}

/**
 * The "how does it work" of an AI feature, one tap from it: what it does,
 * what it reads, what it never does, which model answers and what it costs.
 */
export function AiHelp({ feature }: { feature: AiFeature }) {
  const texts = FEATURE_TEXTS[feature];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 shrink-0 text-muted-foreground md:size-8"
          aria-label={m.ai_help_open()}
          data-ai-help={feature}
        >
          <CircleHelp className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3">
        <h4 className="text-sm font-medium text-pretty">{texts.title()}</h4>
        <dl className="space-y-3">
          <Entry label={m.ai_help_does()} text={texts.body()} />
          <Entry label={m.ai_help_reads()} text={HELP[feature].reads()} />
          <Entry label={m.ai_help_never()} text={HELP[feature].never()} />
          <Entry label={m.ai_help_model()} text={m.ai_help_model_text()} />
          <Entry label={m.ai_help_limits()} text={m.ai_help_limits_text()} />
        </dl>
        <Link
          to={`${getPath(['dashboard', 'settings'])}?tab=ai`}
          className="inline-block text-sm font-medium underline underline-offset-4"
        >
          {m.ai_help_settings_link()}
        </Link>
      </PopoverContent>
    </Popover>
  );
}

export type { AiFeature };
