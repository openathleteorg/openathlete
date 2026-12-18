import { useAiAccessQuery } from '@/api/ai-settings';
import { useGetMyCoachedAthletesQuery } from '@/api/athlete';
import { AiHelp } from '@/components/ai-insight/ai-help';
import { useAiInsightFlow } from '@/components/ai-insight/use-ai-insight-flow';
import { AiSetupDialog } from '@/components/ai-settings';
import { EarlyAccessChip } from '@/components/supporter-perks/locks';
import { Button } from '@/components/ui/button';
import { InsightBanner } from '@/components/ui/insight-banner';
import { Loader } from '@/components/ui/loader';
import { PageTitle } from '@/components/ui/page-title';
import { Textarea } from '@/components/ui/textarea';
import { useAppBar } from '@/hooks/use-app-bar';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { RotateCcw, Send, SparklesIcon } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import {
  AiInsightKind,
  COACH_ASSISTANT_QUESTION_MAX,
  Feature,
  coachAssistantResultSchema,
} from '@openathlete/shared';

import {
  AssistantTurn,
  answerSources,
  athleteName,
  canAskMore,
  conversationWith,
} from './coach-assistant';

const SUGGESTIONS = [
  m.coach_assistant_suggestion_week,
  m.coach_assistant_suggestion_load,
  m.coach_assistant_suggestion_recovery,
];

/**
 * A coach's conversation with the AI about one athlete. The conversation
 * lives in this screen; each question is an AI insight, answered in the
 * background like the other helpers, and the assistant changes nothing.
 */
export function CoachAssistantView({ athleteId }: { athleteId: number }) {
  const { data: athletes } = useGetMyCoachedAthletesQuery();
  const name = athleteName(
    athletes?.find((item) => item.athleteId === athleteId),
  );
  const appBar = useMemo(
    () => ({ title: m.coach_assistant_title(), subtitle: name, back: true }),
    [name],
  );
  useAppBar(appBar);

  const athleteAccess = useAiAccessQuery(athleteId);
  const athleteRefused =
    athleteAccess.data?.athleteDataSharingConsent === false;
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [question, setQuestion] = useState('');
  // The question being answered, to put back in the box if it fails
  const asking = useRef<string | null>(null);

  const flow = useAiInsightFlow({
    subject: { kind: AiInsightKind.COACH_ASSISTANT, athleteId },
    feature: Feature.COACH_ASSISTANT,
    place: 'coach_assistant',
    parse: (result) =>
      coachAssistantResultSchema.safeParse(result).data ?? null,
    // A kept answer means nothing without the conversation it belongs to
    resume: false,
    onReady: (result) => {
      asking.current = null;
      setTurns((current) => [
        ...current,
        {
          role: 'assistant',
          content: result.answer,
          toolsUsed: result.toolsUsed,
        },
      ]);
    },
  });
  const pending = flow.status === 'pending';
  const failed = flow.status === 'failed';
  const full = !canAskMore(turns);

  useEffect(() => {
    if (!failed || asking.current === null) return;
    // The question comes back to the box, to send again
    const content = asking.current;
    asking.current = null;
    setTurns((current) => current.slice(0, -1));
    setQuestion(content);
    // The athlete may have withdrawn their consent meanwhile
    void athleteAccess.refetch();
    // Only the failure is the signal
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed]);

  const send = (text: string) => {
    const content = text.trim();
    if (!content || pending || full || athleteRefused) return;
    if (flow.locked) {
      // Opens the paywall; the question stays in the box
      flow.start();
      return;
    }
    const messages = conversationWith(turns, content);
    asking.current = content;
    setTurns(messages);
    setQuestion('');
    flow.start({ messages });
  };

  // A question the paywall or the AI set-up stopped is not asked: it stays
  useEffect(() => {
    if (flow.setup.open && asking.current !== null) {
      const content = asking.current;
      asking.current = null;
      setTurns((current) => current.slice(0, -1));
      setQuestion(content);
    }
  }, [flow.setup.open]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    send(question);
  };

  return (
    <div className="flex flex-col gap-4 p-4 md:p-6" data-coach-assistant>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SparklesIcon className="size-4 shrink-0" />
          <PageTitle desktopOnly>{m.coach_assistant_title()}</PageTitle>
          <EarlyAccessChip feature={Feature.COACH_ASSISTANT} />
        </div>
        <div className="flex items-center gap-1">
          {turns.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="h-11 md:h-8"
              disabled={pending}
              onClick={() => setTurns([])}
            >
              <RotateCcw className="size-4" />
              {m.coach_assistant_new()}
            </Button>
          )}
          <AiHelp feature={Feature.COACH_ASSISTANT} />
        </div>
      </div>

      <InsightBanner
        text={
          athleteRefused
            ? m.coach_assistant_athlete_consent({ name })
            : m.coach_assistant_intro({ name })
        }
      />

      {turns.length === 0 && !athleteRefused && (
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((suggestion) => (
            <Button
              key={suggestion()}
              variant="outline"
              size="sm"
              className="h-auto min-h-11 rounded-full text-left whitespace-normal md:min-h-8"
              onClick={() => send(suggestion())}
            >
              {suggestion()}
            </Button>
          ))}
        </div>
      )}

      <ol className="flex flex-col gap-3" aria-live="polite">
        {turns.map((turn, index) => (
          <li
            key={index}
            className={cn(
              'max-w-[min(100%,48rem)] rounded-xl px-4 py-3 text-sm',
              turn.role === 'user'
                ? 'self-end bg-primary text-primary-foreground'
                : 'self-start bg-muted',
            )}
            data-role={turn.role}
          >
            {turn.role === 'user' ? (
              <p className="whitespace-pre-wrap">{turn.content}</p>
            ) : (
              <>
                <div className="prose prose-sm dark:prose-invert max-w-none break-words">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {turn.content}
                  </ReactMarkdown>
                </div>
                <p className="mt-2 text-xs text-pretty text-muted-foreground">
                  {turn.toolsUsed?.length
                    ? m.coach_assistant_sources({
                        sources: answerSources(turn.toolsUsed).join(', '),
                      })
                    : m.coach_assistant_no_sources()}{' '}
                  {m.ai_insight_written_by_ai()}
                </p>
              </>
            )}
          </li>
        ))}
        {pending && (
          <li className="flex items-center gap-2 self-start text-sm text-muted-foreground">
            <Loader size="sm" />
            {m.coach_assistant_thinking()}
          </li>
        )}
      </ol>

      {failed && flow.errorMessage && (
        <div className="space-y-1" role="alert" data-coach-assistant-error>
          <p className="text-sm text-pretty">{flow.errorMessage}</p>
          {flow.errorDetail && (
            <p className="text-xs break-words text-muted-foreground">
              {flow.errorDetail}
            </p>
          )}
        </div>
      )}

      {full && (
        <p className="text-sm text-muted-foreground">
          {m.coach_assistant_limit()}
        </p>
      )}

      <form onSubmit={onSubmit} className="flex items-end gap-2">
        <Textarea
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              send(question);
            }
          }}
          maxLength={COACH_ASSISTANT_QUESTION_MAX}
          placeholder={m.coach_assistant_placeholder()}
          aria-label={m.coach_assistant_placeholder()}
          disabled={athleteRefused || full}
          className="min-h-11 flex-1 resize-none"
          rows={2}
        />
        <Button
          type="submit"
          size="icon"
          className="size-11"
          aria-label={m.coach_assistant_send()}
          disabled={!question.trim() || pending || athleteRefused || full}
        >
          <Send className="size-4" />
        </Button>
      </form>

      <AiSetupDialog {...flow.setup} analyticsSource={flow.place} />
    </div>
  );
}
