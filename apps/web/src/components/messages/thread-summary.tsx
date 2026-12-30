import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';
import { calculateUnreadCount } from '@/utils/messages';
import { cn } from '@/utils/shadcn';
import {
  lastMessage,
  previewText,
  threadName,
  threadPartners,
} from '@/utils/thread-preview';
import { isToday } from 'date-fns';
import { Users } from 'lucide-react';

import type { MessageThread } from '@openathlete/shared';

import { SupporterBadge } from '../supporter-perks/supporter-badge';
import { PersonAvatar } from '../ui/person-avatar';
import { UnreadBadge } from '../ui/unread-badge';

interface P {
  thread: MessageThread;
  userId?: number;
  supporter: boolean;
}

/** A conversation in a list: who, what was said last, and when. */
export function ThreadSummary({ thread, userId, supporter }: P) {
  const partners = threadPartners(thread, userId);
  const last = lastMessage(thread);
  const unread = userId ? calculateUnreadCount(thread, userId) : 0;
  const name =
    threadName(thread, userId) ||
    m.message_thread_title({ id: thread.messageThreadId });
  const at = new Date(last?.createdAt ?? thread.createdAt);
  const locale = getDateLocale(getLocale());
  const text = last && previewText(last.content);

  return (
    <span className="flex min-w-0 flex-1 items-center gap-3">
      {partners.length === 1 ? (
        <PersonAvatar name={name} seed={partners[0].userId} />
      ) : (
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary">
          <Users className="size-5" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[0.9375rem] font-semibold">
            <span className="truncate">{name}</span>
            <SupporterBadge show={supporter} />
          </span>
          <time
            dateTime={at.toISOString()}
            className={cn(
              'shrink-0 text-xs',
              unread > 0
                ? 'font-medium text-foreground'
                : 'text-muted-foreground',
            )}
          >
            {isToday(at)
              ? at.toLocaleTimeString(locale, {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : at.toLocaleDateString(locale, {
                  day: 'numeric',
                  month: 'short',
                })}
          </time>
        </span>
        <span className="mt-0.5 flex items-center gap-2">
          <span
            className={cn(
              'min-w-0 flex-1 truncate text-sm',
              unread > 0 ? 'text-foreground' : 'text-muted-foreground',
            )}
          >
            {last && last.senderId === userId && !last.activityNotice
              ? m.messages_preview_you({ text: text ?? '' })
              : text}
          </span>
          <UnreadBadge count={unread} />
        </span>
      </span>
    </span>
  );
}
