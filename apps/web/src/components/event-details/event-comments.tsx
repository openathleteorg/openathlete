import {
  useAddEventCommentMutation,
  useEventCommentsQuery,
  useMarkEventCommentsReadMutation,
} from '@/api/event-comments';
import { RichText } from '@/components/images';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { cn } from '@/utils/shadcn';
import { MessageCircle, Send } from 'lucide-react';
import { FormEvent, useEffect } from 'react';
import { toast } from 'sonner';

import { Event } from '@openathlete/shared';

import { ReplyDraftBar } from '../ai-insight/reply-draft';
import { useReplyDraft } from '../ai-insight/use-reply-draft';

/**
 * The conversation between the athlete and their coaches about one session
 * or activity. Opening it marks it read; it also shows in Messages.
 */
export function EventComments({
  eventId,
  draftReply = false,
  draft,
  onDraft: setDraft,
}: {
  eventId: Event['eventId'];
  draft: string;
  onDraft: (draft: string) => void;
  /** A coach on an athlete's activity: the AI may draft their reply */
  draftReply?: boolean;
}) {
  const { data, isPending } = useEventCommentsQuery(eventId);
  const add = useAddEventCommentMutation(eventId);
  const markRead = useMarkEventCommentsReadMutation(eventId);
  const unread = data?.unread ?? 0;
  const replyDraft = useReplyDraft(eventId, setDraft);
  const drafting = draftReply && replyDraft.status === 'pending';

  useEffect(() => {
    if (unread > 0) markRead.mutate();
    // Once per arrival of unread comments
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread]);

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    const content = draft.trim();
    if (!content || add.isPending) return;
    try {
      await add.mutateAsync(content);
      setDraft('');
    } catch {
      toast.error(m.event_comments_failed());
    }
  };

  return (
    <section
      className="space-y-3 rounded-lg border p-4"
      aria-labelledby={`event-comments-${eventId}`}
      data-event-comments
    >
      <h3
        id={`event-comments-${eventId}`}
        className="flex items-center gap-2 text-sm font-semibold"
      >
        <MessageCircle className="size-4" />
        {m.event_comments_title()}
      </h3>
      {isPending ? (
        <Skeleton className="h-12 w-full" />
      ) : data?.comments.length ? (
        <ol className="space-y-2">
          {data.comments.map((comment) => (
            <li
              key={comment.messageId}
              className={cn(
                'max-w-[85%] space-y-0.5 rounded-lg px-3 py-2 text-sm',
                comment.mine ? 'ml-auto bg-primary/10' : 'mr-auto bg-muted',
              )}
            >
              <p className="text-xs text-muted-foreground">
                {comment.mine
                  ? m.event_comments_you()
                  : `${comment.sender.firstName} ${comment.sender.lastName}`}
                {' · '}
                {comment.createdAt.toLocaleString(getLocale(), {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </p>
              <RichText text={comment.content} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">
          {m.event_comments_empty()}
        </p>
      )}
      {draftReply && <ReplyDraftBar flow={replyDraft} />}
      <form onSubmit={send} className="flex items-end gap-2">
        <div
          className={cn(
            'min-w-0 flex-1',
            drafting && 'ai-rotating-brand-border-textarea',
          )}
        >
          <Textarea
            disabled={drafting}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              // Ctrl or ⌘ + Enter sends; Enter alone starts a new line
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                void send();
              }
            }}
            placeholder={m.event_comments_placeholder()}
            aria-label={m.event_comments_placeholder()}
            maxLength={5000}
            rows={2}
            className="min-h-11 resize-y"
          />
        </div>
        <Button
          type="submit"
          size="icon"
          className="size-11 shrink-0"
          disabled={!draft.trim() || add.isPending}
          aria-label={m.event_comments_send()}
        >
          <Send className="size-4" />
        </Button>
      </form>
    </section>
  );
}
