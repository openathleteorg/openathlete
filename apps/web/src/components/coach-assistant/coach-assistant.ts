import { m } from '@/paraglide/messages';

import {
  COACH_ASSISTANT_ANSWER_MAX,
  COACH_ASSISTANT_MAX_MESSAGES,
  CoachAssistantMessage,
} from '@openathlete/shared';

export type AssistantTurn = CoachAssistantMessage & {
  /** The data tools an answer read */
  toolsUsed?: string[];
};

/** What a tool reads, as the coach would name it */
const SOURCE_OF_TOOL: Record<string, () => string> = {
  get_athlete_context: m.coach_assistant_source_profile,
  get_calendar: m.coach_assistant_source_calendar,
  get_session: m.coach_assistant_source_calendar,
  get_activity: m.coach_assistant_source_activities,
  get_activities: m.coach_assistant_source_activities,
  get_training_load: m.coach_assistant_source_load,
  get_training_volume: m.coach_assistant_source_load,
  get_metrics: m.coach_assistant_source_metrics,
  get_custom_metrics: m.coach_assistant_source_metrics,
  get_capacities: m.coach_assistant_source_records,
  get_records: m.coach_assistant_source_records,
  get_questionnaire_answers: m.coach_assistant_source_questionnaires,
  get_coach_notes: m.coach_assistant_source_notes,
};

/** The kinds of data an answer read, each once, in the order it read them */
export function answerSources(toolsUsed: string[]): string[] {
  const sources = toolsUsed
    .map((tool) => SOURCE_OF_TOOL[tool]?.())
    .filter((source): source is string => Boolean(source));
  return [...new Set(sources)];
}

/** Whether one more question still fits in the conversation */
export function canAskMore(turns: AssistantTurn[]): boolean {
  return turns.length < COACH_ASSISTANT_MAX_MESSAGES;
}

/** The conversation as the API takes it, with a new question at its end */
export function conversationWith(
  turns: AssistantTurn[],
  question: string,
): CoachAssistantMessage[] {
  return [
    ...turns.map(({ role, content }) =>
      role === 'assistant'
        ? { role, content: content.slice(0, COACH_ASSISTANT_ANSWER_MAX) }
        : { role, content },
    ),
    { role: 'user', content: question },
  ];
}

/**
 * How the page names the athlete: "this athlete" until the list of
 * athletes has loaded, or when they are not in it.
 */
export function athleteName(
  athlete:
    | { user?: { firstName?: string | null; lastName?: string | null } | null }
    | undefined,
): string {
  const name = athlete
    ? `${athlete.user?.firstName ?? ''} ${athlete.user?.lastName ?? ''}`.trim()
    : '';
  return name || m.coach_assistant_this_athlete();
}
