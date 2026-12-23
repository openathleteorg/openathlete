import type { Message, MessageThread } from '@openathlete/shared';

/** The people of a conversation, without the reader. */
export function threadPartners(thread: MessageThread, userId?: number) {
  return (thread.participants ?? []).filter(
    (participant) => participant.userId !== userId,
  );
}

/** The conversation with one person, not the comments on an activity. */
export function directThread(
  threads: MessageThread[],
  userId: number,
  partnerId: number,
) {
  return threads.find((thread) => {
    if (thread.eventActivityId) return false;
    const partners = threadPartners(thread, userId);
    return partners.length === 1 && partners[0].userId === partnerId;
  });
}

/**
 * How a conversation is named in a list. The title the server writes joins
 * every participant, so it is replaced for a one-to-one conversation.
 */
export function threadName(thread: MessageThread, userId?: number) {
  const [partner, ...others] = threadPartners(thread, userId);
  if (partner?.user && others.length === 0 && !thread.eventActivityId) {
    const name =
      `${partner.user.firstName ?? ''} ${partner.user.lastName ?? ''}`.trim();
    // A title someone chose stays
    if (name && (!thread.title || thread.title.includes(name))) return name;
  }
  return thread.title;
}

export function lastMessage(thread: MessageThread): Message | undefined {
  return thread.lastMessage ?? thread.messages?.[thread.messages.length - 1];
}

/** One line of text: markdown images and marks say nothing in a preview. */
export function previewText(content: string) {
  return content
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '🖼')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
