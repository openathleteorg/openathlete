// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { EventAPI } from './event.api';
import { useCreateEventMutation } from './event.hooks';

vi.mock('./event.api', () => ({
  EventAPI: { createEvent: vi.fn() },
}));

describe('useCreateEventMutation', () => {
  it("calls the caller's onError when the API refuses the event", async () => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const refusal = new Error('422');
    vi.mocked(EventAPI.createEvent).mockRejectedValue(refusal);
    const onError = vi.fn();
    let mutate: ReturnType<typeof useCreateEventMutation>['mutate'];
    function Probe() {
      mutate = useCreateEventMutation({ onError }).mutate;
      return null;
    }
    const root = createRoot(document.createElement('div'));
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <Probe />
        </QueryClientProvider>,
      ),
    );

    await act(async () => {
      mutate({
        startDate: new Date('2026-12-01T10:00:00Z'),
        endDate: new Date('2026-12-01T11:00:00Z'),
      } as Parameters<typeof EventAPI.createEvent>[0]);
    });

    expect(onError).toHaveBeenCalledWith(
      refusal,
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
    act(() => root.unmount());
  });
});
