// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { CycleAPI } from './cycle.api';
import { useDeleteCycleMutation, useUpdateCycleMutation } from './cycle.hooks';

vi.mock('./cycle.api', () => ({
  CycleAPI: { updateCycle: vi.fn(), deleteCycle: vi.fn() },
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
