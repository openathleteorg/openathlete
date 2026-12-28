import { eventCommentKeys } from '@/api/event-comments';
import { MessagesAPI } from '@/api/messages/messages.api';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { createRefreshBatcher } from '../utils/refresh-batcher';

const FALLBACK_INTERVAL = 60_000;
const RECONCILIATION_INTERVAL = 5 * 60_000;

/** The desktop dashboard already maintains a messages inbox connection. */
export function useCalendarCommentRefresh(enabled: boolean): number {
  const queryClient = useQueryClient();
  const [inboxReady, setInboxReady] = useState(false);

  useEffect(() => {
    setInboxReady(false);
    if (!enabled) return;

    const socket = MessagesAPI.getSocket();
    const refresh = createRefreshBatcher((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    );
    let subscribed = false;

    const subscribe = () => socket.emit('subscribe_inbox');
    const disconnected = () => {
      subscribed = false;
      setInboxReady(false);
    };
    const onEvent = (event: string) => {
      switch (event) {
        case 'inbox_subscribed':
          if (!subscribed) {
            subscribed = true;
            setInboxReady(true);
            // Reconcile changes that happened before the inbox subscription.
            refresh.add(eventCommentKeys.all);
          }
          break;
        case 'new_message':
        case 'messages_read':
        case 'message_updated':
        case 'activity_notice':
        case 'thread_updated':
        case 'thread_created':
          refresh.add(eventCommentKeys.all);
          break;
      }
    };
    socket.on('connect', subscribe);
    socket.on('disconnect', disconnected);
    socket.on('connect_error', disconnected);
    // The chat view manages its own named listeners on this shared socket.
    socket.onAny(onEvent);
    if (socket.connected) subscribe();

    return () => {
      socket.off('connect', subscribe);
      socket.off('disconnect', disconnected);
      socket.off('connect_error', disconnected);
      socket.offAny(onEvent);
      refresh.cancel();
    };
  }, [enabled, queryClient]);

  // Keep a periodic reconciliation for changes without a socket notification,
  // such as marking a comment read from another device.
  return enabled && inboxReady ? RECONCILIATION_INTERVAL : FALLBACK_INTERVAL;
}
