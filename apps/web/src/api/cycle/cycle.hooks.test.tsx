// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { CycleAPI } from './cycle.api';
import {
  useCreateCycleMutation,
  useDeleteCycleMutation,
  useUpdateCycleMutation,
} from './cycle.hooks';

vi.mock('./cycle.api', () => ({
  CycleAPI: {
    createCycle: vi.fn(),
    updateCycle: vi.fn(),
    deleteCycle: vi.fn(),
  },
}));

async function runRefused(mutateWith: (onError: () => void) => () => void) {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const onError = vi.fn();
  let run: () => void = () => {};
  function Probe() {
    run = mutateWith(onError);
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
  await act(async () => run());
  act(() => root.unmount());
  return onError;
}

describe("cycle mutations call the caller's onError", () => {
  it('on a refused update', async () => {
    vi.mocked(CycleAPI.updateCycle).mockRejectedValue(new Error('refused'));
    const onError = await runRefused((onError) => {
      const { mutate } = useUpdateCycleMutation({ onError });
      return () =>
        mutate({ cycleId: 1 } as Parameters<typeof CycleAPI.updateCycle>[0]);
    });
    expect(onError).toHaveBeenCalled();
  });

  it('on a refused delete', async () => {
    vi.mocked(CycleAPI.deleteCycle).mockRejectedValue(new Error('refused'));
    const onError = await runRefused((onError) => {
      const { mutate } = useDeleteCycleMutation({ onError });
      return () => mutate(1);
    });
    expect(onError).toHaveBeenCalled();
  });
});

describe('a cycle written from another screen', () => {
  it('refetches a period list no screen is observing', async () => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    vi.mocked(CycleAPI.createCycle).mockResolvedValue({
      cycleId: 7,
      name: 'Achilles left',
      kind: 'INJURY',
    } as never);

    // The app does not refetch on mount: a list read by the calendar has to
    // be fetched again by the mutation, or the calendar shows it only after
    // a reload. No observer here - the calendar tab is not open.
    const queryFn = vi.fn().mockResolvedValue([]);
    const cache = new QueryClient({
      defaultOptions: {
        queries: { staleTime: 5 * 60 * 1000, refetchOnMount: false },
      },
    });
    await cache.prefetchQuery({
      queryKey: ['CycleAPI.getMyCycles', undefined, 42],
      queryFn,
    });
    expect(queryFn).toHaveBeenCalledTimes(1);

    let create: () => void = () => {};
    function Probe() {
      const { mutate } = useCreateCycleMutation();
      create = () =>
        mutate({
          name: 'Achilles left',
          description: '',
          startDate: new Date(),
          endDate: new Date(),
          kind: 'INJURY',
        } as never);
      return null;
    }
    const root = createRoot(document.createElement('div'));
    act(() =>
      root.render(
        <QueryClientProvider client={cache}>
          <Probe />
        </QueryClientProvider>,
      ),
    );
    await act(async () => create());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    act(() => root.unmount());

    expect(queryFn).toHaveBeenCalledTimes(2);
  });
});
