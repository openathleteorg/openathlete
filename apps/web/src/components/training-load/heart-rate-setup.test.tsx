// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HeartRateSetup } from './heart-rate-setup';

const state = vi.hoisted(() => ({
  metrics: {} as Record<string, { value: number }> | undefined,
  suggestion: { hrMax: 187 as number | null, sessions: 84 },
  me: 7,
  create: vi.fn(
    async (_: { body: { type: string; value: number } }) => undefined,
  ),
  asked: [] as boolean[],
}));
vi.mock('@/api/athlete', () => ({
  useGetMyAthleteQuery: () => ({ data: { athleteId: state.me } }),
}));
vi.mock('@/api/metric', () => ({
  useGetLatestMetricsQuery: () => ({ data: state.metrics }),
  useHeartRateSuggestionQuery: (_: unknown, enabled: boolean) => {
    state.asked.push(enabled);
    return { data: enabled ? state.suggestion : undefined };
  },
  useCreateMetricMutation: () => ({
    mutateAsync: state.create,
    isPending: false,
  }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('@/api/metric/metric.keys', () => ({
  invalidateMetricDependentQueries: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('HeartRateSetup', () => {
  let root: Root;
  let host: HTMLElement;
  const render = (athleteId?: number) =>
    act(() => root.render(<HeartRateSetup athleteId={athleteId} />));
  const input = (index: number) =>
    host.querySelectorAll('input')[index] as HTMLInputElement;

  beforeEach(() => {
    state.metrics = {};
    state.suggestion = { hrMax: 187, sessions: 84 };
    state.create.mockClear();
    state.asked = [];
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('proposes the max of the sessions and saves both values on the click only', async () => {
    render();
    expect(host.textContent).toContain('84');
    expect(input(0).value).toBe('187');
    expect(input(1).value).toBe('60');
    expect(state.create).not.toHaveBeenCalled();

    await act(async () => {
      host
        .querySelector('form')!
        .dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        );
    });
    expect(
      state.create.mock.calls.map(([call]) => [
        call.body.type,
        call.body.value,
      ]),
    ).toEqual([
      ['HR_MAX', 187],
      ['HR_REST', 60],
    ]);
  });

  it('asks for the values without a proposal, and keeps the button off', () => {
    state.suggestion = { hrMax: null, sessions: 2 };
    render();
    expect(input(0).value).toBe('');
    expect(host.querySelector('button')!.disabled).toBe(true);
  });

  it('neither shows nor touches a max already set, a coach may have set it', async () => {
    state.metrics = { HR_MAX: { value: 192 } };
    render();
    expect(state.asked).toEqual([false]);
    expect(host.querySelectorAll('input')).toHaveLength(1);
    expect(input(0).value).toBe('60');
    await act(async () => {
      host
        .querySelector('form')!
        .dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        );
    });
    expect(state.create).toHaveBeenCalledTimes(1);
    expect(state.create).toHaveBeenCalledWith({
      body: expect.objectContaining({ type: 'HR_REST', value: 60 }),
    });
  });

  it('shows nothing with both values, nor on another athlete', () => {
    state.metrics = { HR_MAX: { value: 190 }, HR_REST: { value: 50 } };
    render();
    expect(host.querySelector('[data-hr-setup]')).toBeNull();
    state.metrics = {};
    render(8);
    expect(host.querySelector('[data-hr-setup]')).toBeNull();
  });
});
