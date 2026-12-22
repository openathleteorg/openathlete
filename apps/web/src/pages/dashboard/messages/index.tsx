import {
  useCreateThreadMutation as useCreateMessageThreadMutation,
  useDeleteThreadMutation as useDeleteMessageThreadMutation,
  useGetUserThreadsQuery as useGetMessageThreadsQuery,
  useMessagesWebSocket,
} from '@/api/messages';
import { messagesKeys } from '@/api/messages/messages.keys';
import { useSupporterBadges } from '@/api/subscription';
import { useGetMeQuery } from '@/api/user';
import { ChatInput } from '@/components/chatbot/chat-input';
import { ConfirmAction } from '@/components/confirm-action';
import { BroadcastControls } from '@/components/messages/broadcast-controls';
import { MessageMessages } from '@/components/messages/message-messages';
import { MessageSearch } from '@/components/messages/message-search';
import { NewMessageThreadDialog } from '@/components/messages/new-message-thread-dialog';
import { ThreadSummary } from '@/components/messages/thread-summary';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { SkeletonListItem } from '@/components/ui/skeleton';
import { SwipeRow } from '@/components/ui/swipe-row';
import { useAppBar } from '@/hooks/use-app-bar';
import { useIsMobile } from '@/hooks/use-mobile';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { hapticTap, hapticWarning } from '@/utils/haptics';
import type { MessageSearchTarget } from '@/utils/message-search';
import { calculateUnreadCount } from '@/utils/messages';
import { cn } from '@/utils/shadcn';
import { directThread, threadName } from '@/utils/thread-preview';
import { useQueryClient } from '@tanstack/react-query';
import { MessageCircle, Plus, Trash2 } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import { AgentThread, Message, MessageThread } from '@openathlete/shared';

type ThreadFilter = 'all' | 'unread';

function formatConversationCount(count: number) {
  const label =
    new Intl.PluralRules(getLocale()).select(count) === 'one'
      ? m.chatbot_conversation()
      : m.chatbot_conversations();

  return `${count} ${label}`;
}

function MessagesContent() {
  const queryClient = useQueryClient();
  const posthog = usePostHog();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState<ThreadFilter>('all');
  const [newThreadDialogOpen, setNewThreadDialogOpen] = useState(false);
  const [searchTarget, setSearchTarget] = useState<MessageSearchTarget | null>(
    null,
  );
  const [activeMessageThreadId, setActiveMessageThreadId] = useState<
    number | null
  >(null);
  const [mobileView, setMobileView] = useState<'list' | 'conversation'>('list');
  const isMobile = useIsMobile();
  const { data: messageThreads, isLoading: isLoadingMessageThreads } =
    useGetMessageThreadsQuery();
  const createMessageThreadMutation = useCreateMessageThreadMutation();
  const deleteMessageThreadMutation = useDeleteMessageThreadMutation();
  const { data: currentUser } = useGetMeQuery();

  const { sendMessage: sendMessageMessage } = useMessagesWebSocket({
    messageThreadId: activeMessageThreadId || undefined,
    onNewMessage: () => {
      // Messages will be invalidated via React Query
    },
    onError: (error) => {
      console.error('[MessagesPage] WebSocket error:', error);
      toast.error(m.ui_send_failed());
      // The message shown as being sent was not: back to what the server has
      void queryClient.invalidateQueries({
        queryKey: messagesKeys.getThreadMessages(activeMessageThreadId ?? 0),
      });
    },
  });

  useMessagesWebSocket({
    onNewMessage: () => {
      // Thread list will be invalidated via React Query
    },
    onMessagesRead: () => {
      // Thread list will be invalidated via React Query
    },
  });

  const isLoading = isLoadingMessageThreads;
  const allThreads = messageThreads;

  const threads = useMemo(() => {
    if (!allThreads) return undefined;
    if (filter === 'all' || !currentUser) {
      return allThreads;
    }
    // For messages mode, filter by unread count
    const messageThreadsArray = messageThreads || [];
    return messageThreadsArray.filter((thread: MessageThread) => {
      const unreadCount = calculateUnreadCount(thread, currentUser.userId);
      return unreadCount > 0;
    });
  }, [allThreads, filter, currentUser, messageThreads]);
  // The other person of a one-to-one conversation, for the Supporter heart
  const partnerOf = (thread: AgentThread | MessageThread): number | null => {
    const others =
      (thread as MessageThread).participants?.filter(
        (participant) => participant.userId !== currentUser?.userId,
      ) ?? [];
    return others.length === 1 ? others[0].userId : null;
  };
  const badges = useSupporterBadges(
    (messageThreads ?? []).flatMap((thread: MessageThread) =>
      (thread.participants ?? [])
        .map((participant) => participant.userId)
        .filter((userId) => userId !== currentUser?.userId),
    ),
  );

  const activeId = activeMessageThreadId;
  const setActiveId = setActiveMessageThreadId;
  const deleteThreadMutation = deleteMessageThreadMutation;
  const isStreaming = false;

  // Auto-create a first thread when the user has none at all. Checked on
  // every thread, not the filtered list: an empty "Unread" view used to
  // create a new conversation on each refresh.
  useEffect(() => {
    if (
      currentUser &&
      allThreads &&
      allThreads.length === 0 &&
      !searchParams.get('with') &&
      !isLoading &&
      !createMessageThreadMutation.isPending
    ) {
      // The API requires the creator to be a participant
      createMessageThreadMutation.mutate(
        {
          title: m.chatbot_new_conversation(),
          participantUserIds: [currentUser.userId],
        },
        {
          onSuccess: (newThread) => {
            posthog?.capture(AnalyticsEvent.messages_thread_created, {
              trigger: 'auto_empty_state',
              participant_count: 0,
            });
            setActiveMessageThreadId(newThread.messageThreadId);
          },
        },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allThreads, isLoading, currentUser]);

  useEffect(() => {
    if (!isMobile && threads && threads.length > 0 && !activeId) {
      setActiveId((threads[0] as MessageThread).messageThreadId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threads, activeId, isMobile]);

  const handleThreadClick = useCallback(
    (threadId: number) => {
      setActiveId(threadId);
      if (isMobile) {
        setMobileView('conversation');
      }
    },
    [isMobile, setActiveId],
  );

  // Coming from an athlete's page: straight to the conversation with them,
  // opened if there is none yet
  const partnerId = Number(searchParams.get('with'));
  useEffect(() => {
    if (!partnerId || !messageThreads || !currentUser) return;
    setSearchParams({}, { replace: true });
    const existing = directThread(
      messageThreads,
      currentUser.userId,
      partnerId,
    );
    if (existing) {
      handleThreadClick(existing.messageThreadId);
      return;
    }
    createMessageThreadMutation.mutate(
      { participantUserIds: [currentUser.userId, partnerId] },
      {
        onSuccess: (thread) => handleThreadClick(thread.messageThreadId),
        onError: () => toast.error(m.ui_send_failed()),
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerId, messageThreads, currentUser]);

  const handleSearchResult = (target: MessageSearchTarget) => {
    setSearchTarget(target);
    setFilter('all');
    handleThreadClick(target.messageThreadId);
  };

  const handleBackToList = useCallback(() => {
    setMobileView('list');
    setActiveId(null);
  }, [setActiveId]);

  const handleNewConversation = useCallback(() => {
    setNewThreadDialogOpen(true);
  }, [setNewThreadDialogOpen]);

  const pageTitle = m.messages();
  const activeThread = messageThreads?.find(
    (thread) => thread.messageThreadId === activeMessageThreadId,
  );
  const conversationTitle = activeId
    ? (activeThread && threadName(activeThread, currentUser?.userId)) ||
      m.message_thread_title({ id: activeId })
    : pageTitle;

  const inConversation = mobileView === 'conversation';
  const appBar = useMemo(
    () => ({
      title: inConversation ? conversationTitle : pageTitle,
      back: inConversation,
      onBack: inConversation ? handleBackToList : undefined,
      hideTabBar: inConversation,
      fullHeight: inConversation,
      trailing: inConversation ? (
        <MessageSearch
          activeThreadId={activeId}
          onSelect={handleSearchResult}
        />
      ) : (
        <>
          <MessageSearch onSelect={handleSearchResult} />
          <BroadcastControls compact />
          <Button
            variant="ghost"
            size="icon"
            className="size-11 rounded-full"
            aria-label={m.chatbot_new_conversation()}
            onClick={handleNewConversation}
          >
            <Plus className="size-5" />
          </Button>
        </>
      ),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [inConversation, conversationTitle, pageTitle, activeId],
  );
  useAppBar(appBar);

  const handleCreateMessageThread = useCallback(
    (participantUserIds: number[]) => {
      createMessageThreadMutation.mutate(
        { participantUserIds },
        {
          onSuccess: (thread) => {
            posthog?.capture(AnalyticsEvent.messages_thread_created, {
              trigger: 'user',
              participant_count: participantUserIds.length,
            });
            setActiveMessageThreadId(thread.messageThreadId);
            setNewThreadDialogOpen(false);
          },
        },
      );
    },
    [createMessageThreadMutation, posthog],
  );

  const [deletingId, setDeletingId] = useState<number | null>(null);
  const handleDeleteConversation = (threadId: number) => {
    hapticWarning();
    setDeletingId(threadId);
  };
  const confirmDelete = () => {
    if (deletingId === null) return;
    // Deleting the last conversation is allowed: the page then starts an
    // empty one, so a message sent to nobody can still be removed
    deleteThreadMutation.mutate(deletingId, {
      onSuccess: () => {
        posthog?.capture(AnalyticsEvent.messages_thread_deleted);
        if (activeMessageThreadId === deletingId) {
          setActiveMessageThreadId(null);
          setMobileView('list');
        }
      },
      onSettled: () => setDeletingId(null),
    });
  };
  const deleteDialog = (
    <ConfirmAction
      open={deletingId !== null}
      onClose={() => setDeletingId(null)}
      onConfirm={confirmDelete}
      title={m.messages_delete_title()}
      message={m.messages_delete_message()}
      confirmText={m.delete_()}
      isLoading={deleteThreadMutation.isPending}
    />
  );

  const handleSendMessage = useCallback(
    (content: string) => {
      setSearchTarget(null);
      posthog?.capture(AnalyticsEvent.messages_message_sent, {
        char_length_bucket:
          content.length > 2000
            ? 'xlarge'
            : content.length > 500
              ? 'large'
              : 'normal',
      });
      hapticTap();
      // Shown at once; the server's own copy takes its place
      if (activeMessageThreadId && currentUser) {
        const now = new Date().toISOString();
        queryClient.setQueryData<Message[]>(
          messagesKeys.getThreadMessages(activeMessageThreadId),
          (messages) => [
            ...(messages ?? []),
            {
              messageId: -Date.now(),
              messageThreadId: activeMessageThreadId,
              senderId: currentUser.userId,
              content,
              createdAt: now,
              updatedAt: now,
            },
          ],
        );
      }
      void sendMessageMessage(content);
    },
    [
      posthog,
      sendMessageMessage,
      queryClient,
      activeMessageThreadId,
      currentUser,
    ],
  );

  if (isLoading) {
    return (
      <div className="p-2">
        {Array.from({ length: 6 }, (_, index) => (
          <SkeletonListItem key={index} />
        ))}
      </div>
    );
  }

  if (isMobile) {
    if (mobileView === 'list') {
      return (
        <div className="flex flex-col bg-background">
          <div className="flex gap-2 px-4 pt-1 pb-2">
            {(['all', 'unread'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                className={cn(
                  'relative flex h-9 items-center rounded-full px-4 text-sm font-medium after:absolute after:inset-x-0 after:-inset-y-1',
                  filter === value
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-secondary text-secondary-foreground',
                )}
                onClick={() => setFilter(value)}
              >
                {value === 'all'
                  ? m.messages_filter_all()
                  : m.messages_filter_unread()}
              </button>
            ))}
          </div>
          {filter === 'unread' && threads?.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              {m.messages_no_unread()}
            </p>
          )}
          <div className="divide-y divide-border/60">
            {(threads as MessageThread[] | undefined)?.map((thread) => (
              <SwipeRow
                key={thread.messageThreadId}
                deleteLabel={m.delete_()}
                onDelete={() =>
                  handleDeleteConversation(thread.messageThreadId)
                }
              >
                <button
                  type="button"
                  data-message-thread={thread.messageThreadId}
                  className="flex min-h-19 w-full min-w-0 items-center px-4 py-3 text-left transition-colors active:bg-accent"
                  onClick={() => {
                    setSearchTarget(null);
                    handleThreadClick(thread.messageThreadId);
                  }}
                >
                  <ThreadSummary
                    thread={thread}
                    userId={currentUser?.userId}
                    supporter={badges.has(partnerOf(thread) ?? 0)}
                  />
                </button>
              </SwipeRow>
            ))}
          </div>

          {deleteDialog}
          <NewMessageThreadDialog
            open={newThreadDialogOpen}
            onOpenChange={setNewThreadDialogOpen}
            onConfirm={handleCreateMessageThread}
            isLoading={createMessageThreadMutation.isPending}
          />
        </div>
      );
    }

    return (
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {activeId && (
            <MessageMessages
              messageThreadId={activeId}
              searchTarget={searchTarget}
            />
          )}
        </div>
        <div className="shrink-0 border-t bg-background p-3 pb-[calc(0.75rem+var(--safe-bottom))]">
          {activeId && (
            <ChatInput
              threadId={activeId}
              allowImages
              onSendMessage={handleSendMessage}
              isStreaming={isStreaming}
            />
          )}
        </div>
      </div>
    );
  }

  // Desktop: show sidebar and conversation side by side
  return (
    <div className="flex h-screen bg-background">
      {/* Threads sidebar */}
      <div className="hidden md:flex md:flex-col w-80 border-r border-border min-h-0">
        <div className="flex-shrink-0 p-4 border-b border-border">
          <div className="flex items-center justify-between mb-4">
            <MessageSearch onSelect={handleSearchResult} />
            <div className="flex items-center gap-1">
              <BroadcastControls />
              <Button
                onClick={handleNewConversation}
                size="icon"
                variant="default"
                aria-label={m.chatbot_new_conversation()}
                disabled={createMessageThreadMutation.isPending}
              >
                <Plus className="h-5 w-5" />
              </Button>
            </div>
          </div>
          <div className="flex items-center gap-2 mb-2">
            <Button
              variant={filter === 'all' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setFilter('all')}
              className="h-7"
            >
              {m.messages_filter_all()}
            </Button>
            <Button
              variant={filter === 'unread' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setFilter('unread')}
              className="h-7"
            >
              {m.messages_filter_unread()}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {formatConversationCount(threads?.length || 0)}
          </p>
        </div>

        {/* Radix lays its content out as a table, which grows with the longest
            message instead of cutting it */}
        <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:!block">
          <div className="p-2 space-y-1">
            {filter === 'unread' && threads?.length === 0 && (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                {m.messages_no_unread()}
              </p>
            )}
            {(threads as MessageThread[] | undefined)?.map((thread) => {
              const threadId = thread.messageThreadId;
              return (
                <div key={threadId} className="group relative">
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTarget(null);
                      handleThreadClick(threadId);
                    }}
                    className={cn(
                      'flex w-full items-center rounded-lg p-3 text-left transition-colors hover:bg-accent',
                      activeId === threadId && 'bg-accent',
                    )}
                  >
                    <ThreadSummary
                      thread={thread}
                      userId={currentUser?.userId}
                      supporter={badges.has(partnerOf(thread) ?? 0)}
                    />
                  </button>
                  <Button
                    variant="secondary"
                    size="icon"
                    className="absolute right-2 bottom-2 size-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-destructive"
                    aria-label={m.delete_()}
                    onClick={() => handleDeleteConversation(threadId)}
                    disabled={deleteThreadMutation.isPending}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              );
            })}
          </div>
        </ScrollArea>
      </div>

      {/* Main chat area */}
      <div className="flex-1 flex flex-col min-h-0">
        {activeId ? (
          <>
            <div className="flex-shrink-0 border-b border-border p-4 flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold min-w-0 break-words">
                {conversationTitle}
              </h2>
              <MessageSearch
                activeThreadId={activeId}
                onSelect={handleSearchResult}
              />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
              <MessageMessages
                messageThreadId={activeId}
                searchTarget={searchTarget}
              />
            </div>

            <Separator className="flex-shrink-0" />
            <div className="flex-shrink-0 p-4 bg-background">
              <ChatInput
                threadId={activeId}
                allowImages
                onSendMessage={handleSendMessage}
                isStreaming={isStreaming}
              />
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-muted-foreground">
            <div className="text-center">
              <MessageCircle className="h-16 w-16 mx-auto mb-4 opacity-20" />
              <p>{m.chatbot_select_or_create()}</p>
            </div>
          </div>
        )}
      </div>

      {deleteDialog}
      <NewMessageThreadDialog
        open={newThreadDialogOpen}
        onOpenChange={setNewThreadDialogOpen}
        onConfirm={handleCreateMessageThread}
        isLoading={createMessageThreadMutation.isPending}
      />
    </div>
  );
}

export function MessagesPage() {
  return (
    <>
      <title>{m.messages()}</title>
      <MessagesContent />
    </>
  );
}
