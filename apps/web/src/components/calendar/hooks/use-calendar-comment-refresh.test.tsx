// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useCalendarCommentRefresh } from './use-calendar-comment-refresh';

const state = vi.hoisted(() => {
  const listeners = new Map<string, Set<() => void>>();
  const anyListeners = new Set<(event: string) => void>();
  const socket = {
    connected: true,
    emit: vi.fn(),
    on: (event: string, cb: () => void) => {
      const set = listeners.get(event) ?? new Set();
      set.add(cb);
      listeners.set(event, set);
    },
    off: (event: string, cb: () => void) => listeners.get(event)?.delete(cb),
    onAny: (cb: (event: string) => void) => anyListeners.add(cb),
    offAny: (cb: (event: string) => void) => anyListeners.delete(cb),
  };
  return {
    socket,
    listeners,
    anyListeners,
    receive: (event: string) => {
      listeners.get(event)?.forEach((cb) => cb());
      anyListeners.forEach((cb) => cb(event));
    },
    client: { invalidateQueries: vi.fn().mockResolvedValue(undefined) },
    getSocket: vi.fn(() => socket),
  };
});

vi.mock('@/api/event-comments', () => ({
  eventCommentKeys: { all: ['event-comments'] },
}));
vi.mock('@/api/messages/messages.api', () => ({
  MessagesAPI: { getSocket: state.getSocket },
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => state.client,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let container: HTMLDivElement;
let interval: number;
function Harness({ enabled }: { enabled: boolean }) {
  interval = useCalendarCommentRefresh(enabled);
  return null;
}
async function mount(enabled: boolean) {
  await act(async () => root?.render(<Harness enabled={enabled} />));
}
async function unmount() {
  await act(async () => root?.unmount());
  root = undefined;
}

describe('calendar comment refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    state.socket.connected = true;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await unmount();
    container.remove();
    vi.useRealTimers();
  });

  it('reconciles every five minutes only after the inbox acknowledges its subscription', async () => {
    await mount(true);
    expect(state.socket.emit).toHaveBeenCalledWith('subscribe_inbox');
    expect(interval).toBe(60_000);
    await act(async () => state.receive('inbox_subscribed'));
    expect(interval).toBe(300_000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(state.client.invalidateQueries).toHaveBeenCalledTimes(1);
    await act(async () => state.receive('disconnect'));
    expect(interval).toBe(60_000);
    await act(async () => state.receive('connect'));
    expect(interval).toBe(60_000);
    await act(async () => state.receive('inbox_subscribed'));
    expect(interval).toBe(300_000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(state.client.invalidateQueries).toHaveBeenCalledTimes(2);
    await unmount();
    expect(state.anyListeners.size).toBe(0);
  });

  it('coalesces incoming message events and ignores unrelated socket events', async () => {
    await mount(true);
    await act(async () => state.receive('inbox_subscribed'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    state.client.invalidateQueries.mockClear();
    await act(async () => {
      state.receive('new_message');
      state.receive('new_message');
      state.receive('messages_read');
      state.receive('thread_updated');
      state.receive('unrelated_event');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(state.client.invalidateQueries).toHaveBeenCalledExactlyOnceWith({
      queryKey: ['event-comments'],
    });
  });

  it('keeps the one-minute fallback without opening a socket on mobile', async () => {
    await mount(false);
    expect(interval).toBe(60_000);
    expect(state.getSocket).not.toHaveBeenCalled();
  });
});
