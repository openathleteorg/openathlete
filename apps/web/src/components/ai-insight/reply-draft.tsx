import { AiSetupDialog } from '@/components/ai-settings';
import { Button } from '@/components/ui/button';
import { SparklesIcon } from '@/components/ui/sparkles-icon';
import { m } from '@/paraglide/messages';

import { Feature } from '@openathlete/shared';

import { ButtonLock, EarlyAccessChip } from '../supporter-perks/locks';
import { AiHelp } from './ai-help';
import type { useReplyDraft } from './use-reply-draft';

/** The button above the message field, and what it says while it works */
export function ReplyDraftBar({
  flow,
}: {
  flow: ReturnType<typeof useReplyDraft>;
}) {
  if (flow.hidden) return null;
  const { status } = flow;
  return (
    <div className="space-y-1" data-ai-insight={flow.feature}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-11 md:h-8"
          isLoading={status === 'pending'}
          onClick={() => flow.start({ refresh: status === 'ready' })}
          data-ai-insight-start
        >
          {status !== 'pending' && <SparklesIcon className="size-4" />}
          {status === 'pending'
            ? m.ai_reply_draft_writing()
            : status === 'ready'
              ? m.ai_reply_draft_again()
              : m.ai_reply_draft_cta()}
          {flow.locked && <ButtonLock feature={flow.feature} />}
        </Button>
        <EarlyAccessChip feature={flow.feature} />
        <AiHelp feature={Feature.AI_REPLY_DRAFT} />
      </div>
      {status === 'pending' && (
        <p className="text-xs text-muted-foreground" role="status">
          {m.ai_reply_draft_wait()}
        </p>
      )}
      {status === 'ready' && (
        <p className="text-xs text-pretty text-muted-foreground">
          {m.ai_reply_draft_check()}
        </p>
      )}
      {status === 'failed' && (
        <p className="text-xs text-pretty text-destructive" role="alert">
          {flow.errorMessage}
          {flow.errorDetail ? ` (${flow.errorDetail})` : ''}
        </p>
      )}
      <AiSetupDialog {...flow.setup} analyticsSource={flow.place} />
    </div>
  );
}
