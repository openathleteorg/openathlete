import { useCoachAssistantMutation } from '@/api/agent';
import { useAiAccessQuery, useAiTaskAvailable } from '@/api/ai-settings';
import { useGetMyCoachedAthletesQuery } from '@/api/athlete';
import { AiSetupDialog } from '@/components/ai-settings';
import { EarlyAccessChip } from '@/components/supporter-perks/locks';
import { Button } from '@/components/ui/button';
import { InsightBanner } from '@/components/ui/insight-banner';
import { Loader } from '@/components/ui/loader';
import { PageTitle } from '@/components/ui/page-title';
import { Textarea } from '@/components/ui/textarea';
import { useAppBar } from '@/hooks/use-app-bar';
import { m } from '@/paraglide/messages';
import { aiErrorCode, aiErrorMessage } from '@/utils/ai-errors';
import { cn } from '@/utils/shadcn';
import { RotateCcw, Send } from 'lucide-react';
import { FormEvent, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { toast } from 'sonner';

import {
  AiErrorCode,
  AiTask,
  COACH_ASSISTANT_QUESTION_MAX,
  Feature,
} from '@openathlete/shared';

import {
  AssistantTurn,
  answerSources,
  canAskMore,
  conversationWith,
} from './coach-assistant';

/** Errors the setup dialog resolves: a key, a plan or the coach's consent */
const SETUP_ERRORS = [
  AiErrorCode.NOT_CONFIGURED,
  AiErrorCode.HOSTED_QUOTA_EXCEEDED,
  AiErrorCode.CONSENT_REQUIRED,
];

const SUGGESTIONS = [
  m.coach_assistant_suggestion_week,
  m.coach_assistant_suggestion_load,
  m.coach_assistant_suggestion_recovery,
];

/**
 * A coach's conversation with the AI about one athlete. It lives in this
 * screen only: nothing is stored, and the assistant changes nothing.
 */
export function CoachAssistantView({ athleteId }: { athleteId: number }) {
  const { data: athletes } = useGetMyCoachedAthletesQuery();
  const athlete = athletes?.find((item) => item.athleteId === athleteId);
  const name = athlete
    ? `${athlete.user?.firstName ?? ''} ${athlete.user?.lastName ?? ''}`.trim()
    : '';
  const appBar = useMemo(
    () => ({ title: m.coach_assistant_title(), subtitle: name, back: true }),
    [name],
  );
  useAppBar(appBar);

  const { available } = useAiTaskAvailable(AiTask.COACH_ASSISTANT);
  const { data: athleteAccess } = useAiAccessQuery(athleteId);
  const athleteRefused = athleteAccess?.athleteDataSharingConsent === false;
  const ask = useCoachAssistantMutation();
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [question, setQuestion] = useState('');
  const [setupOpen, setSetupOpen] = useState(false);
  const full = !canAskMore(turns);

  const send = (text: string) => {
    const content = text.trim();
    if (!content || ask.isPending || full || athleteRefused) return;
    if (!available) {
      setSetupOpen(true);
      return;
    }
    const messages = conversationWith(turns, content);
    setTurns(messages);
    setQuestion('');
    ask.mutate(
      { athleteId, messages },
      {
        onSuccess: (answer) =>
          setTurns([
            ...messages,
            {
              role: 'assistant',
              content: answer.answer,
              toolsUsed: answer.toolsUsed,
            },
          ]),
        onError: (error) => {
          // The question comes back to the box, to send again
          setTurns(turns);
          setQuestion(content);
          const code = aiErrorCode(error);
          if (code && SETUP_ERRORS.includes(code)) {
            setSetupOpen(true);
            return;
          }
          toast.error(aiErrorMessage(error) ?? m.coach_assistant_error());
        },
      },
    );
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    send(question);
  };

  return (
    <div className="flex flex-col gap-4 p-4 md:p-6" data-coach-assistant>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <PageTitle desktopOnly>{m.coach_assistant_title()}</PageTitle>
          <EarlyAccessChip feature={Feature.COACH_ASSISTANT} />
        </div>
        {turns.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            className="h-11 md:h-8"
            disabled={ask.isPending}
            onClick={() => setTurns([])}
          >
            <RotateCcw className="size-4" />
            {m.coach_assistant_new()}
          </Button>
        )}
      </div>

      {athleteRefused ? (
        <InsightBanner text={m.coach_assistant_athlete_consent({ name })} />
      ) : (
        <InsightBanner
          text={m.coach_assistant_intro({ name })}
          source={m.coach_assistant_disclaimer()}
        />
      )}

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
                <p className="mt-2 text-xs text-muted-foreground">
                  {turn.toolsUsed?.length
                    ? m.coach_assistant_sources({
                        sources: answerSources(turn.toolsUsed).join(', '),
                      })
                    : m.coach_assistant_no_sources()}
                </p>
              </>
            )}
          </li>
        ))}
        {ask.isPending && (
          <li className="flex items-center gap-2 self-start text-sm text-muted-foreground">
            <Loader size="sm" />
            {m.coach_assistant_thinking()}
          </li>
        )}
      </ol>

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
          disabled={!question.trim() || ask.isPending || athleteRefused || full}
        >
          <Send className="size-4" />
        </Button>
      </form>

      <AiSetupDialog
        open={setupOpen}
        onOpenChange={setSetupOpen}
        analyticsSource="coach_assistant"
      />
    </div>
  );
}
