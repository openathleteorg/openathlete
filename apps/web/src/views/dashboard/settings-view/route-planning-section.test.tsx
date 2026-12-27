// @vitest-environment jsdom
import { RoutingServiceAPI } from '@/api/routing-service';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError, type AxiosResponse } from 'axios';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RoutingServiceStatusDto } from '@openathlete/shared';

import { RoutePlanningSection } from './route-planning-section';

const access = vi.hoisted(() => ({ current: 'free' }));
vi.mock('@/hooks/use-feature', () => ({
  useFeature: () => ({
    available: access.current === 'free',
    hidden: access.current === 'hidden',
  }),
}));
vi.mock('@/components/supporter-perks/locks', () => ({
  EarlyAccessChip: () => null,
  LockedPanel: () => <i data-locked />,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const NONE: RoutingServiceStatusDto = {
  state: 'disconnected',
  keyHint: null,
  quotas: [],
  checkedAt: null,
};
const connected = (checkedAt = new Date()): RoutingServiceStatusDto => ({
  state: 'connected',
  keyHint: '••••1234',
  quotas: [
    {
      use: 'directions',
      limit: 2000,
      remaining: 1500,
      resetsAt: new Date(Date.now() + 3600_000).toISOString(),
    },
    { use: 'geocoding', limit: null, remaining: 7, resetsAt: null },
    { use: 'snapping', limit: null, remaining: null, resetsAt: null },
  ],
  checkedAt: checkedAt.toISOString(),
});

describe('RoutePlanningSection', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    access.current = 'free';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const settle = () =>
    act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  const show = async (status: RoutingServiceStatusDto) => {
    vi.spyOn(RoutingServiceAPI, 'status').mockResolvedValue(status);
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <RoutePlanningSection />
        </QueryClientProvider>,
      ),
    );
    await settle();
  };
  const click = async (text: string) => {
    const button = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes(text),
    )!;
    act(() => button.click());
    await settle();
  };
  const type = (value: string) => {
    const input = container.querySelector<HTMLInputElement>('#route-key')!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const use = (name: string) =>
    container.querySelector(`[data-routing-use="${name}"]`)!;

  it('explains how to get a key, says why one is refused, then takes it', async () => {
    const save = vi.spyOn(RoutingServiceAPI, 'save').mockRejectedValueOnce(
      new AxiosError('', '', undefined, undefined, {
        status: 400,
        data: { message: 'ROUTING_KEY_REJECTED' },
      } as AxiosResponse),
    );
    await show(NONE);
    expect(container.querySelector('a')!.href).toBe(
      'https://account.heigit.org/signup',
    );
    type(' wrong-key-1234 ');
    await click('Check and save');
    expect(save.mock.calls[0][0]).toEqual({ apiKey: 'wrong-key-1234' });
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      'accepted',
    );

    save.mockResolvedValueOnce(connected());
    await click('Check and save');
    expect(container.textContent).toContain('••••1234');
    expect(container.querySelector('#route-key')).toBeNull();
  });

  it('says what is left in words, and what the service did not tell', async () => {
    const refresh = vi.spyOn(RoutingServiceAPI, 'refresh');
    await show(connected());
    await click('How much is left');
    expect(use('directions').textContent).toContain('1,500 of 2,000 left');
    expect(use('directions').textContent).toContain('Back to full on');
    expect(
      use('directions')
        .querySelector('[role="progressbar"]')!
        .getAttribute('aria-valuenow'),
    ).toBe('1500');
    expect(use('geocoding').textContent).toContain('7 left');
    expect(use('snapping').textContent).toContain('Not stated');
    expect(use('snapping').querySelector('[role="progressbar"]')).toBeNull();
    // Fresh numbers: asking again would cost requests
    expect(refresh).not.toHaveBeenCalled();
  });

  it('asks again on opening when the numbers are old', async () => {
    const refresh = vi
      .spyOn(RoutingServiceAPI, 'refresh')
      .mockResolvedValue(connected());
    await show(connected(new Date(Date.now() - 3600_000)));
    expect(refresh).not.toHaveBeenCalled();
    await click('How much is left');
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('asks for a new key when the saved one is refused', async () => {
    await show({ ...connected(), state: 'key_rejected' });
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      'no longer accepts',
    );
    expect(container.querySelector('#route-key')).not.toBeNull();
    expect(container.textContent).not.toContain('How much is left');
  });

  it('locks adding a key, never removing the one there', async () => {
    access.current = 'locked';
    await show(NONE);
    expect(container.querySelector('[data-locked]')).not.toBeNull();
    expect(container.querySelector('#route-key')).toBeNull();
    act(() => root.unmount());

    for (const state of ['locked', 'hidden']) {
      access.current = state;
      for (const status of [
        connected(),
        { ...connected(), state: 'key_rejected' as const },
      ]) {
        root = createRoot(container);
        await show(status);
        expect(container.textContent).toContain('••••1234');
        const buttons = [...container.querySelectorAll('button')];
        expect(buttons.map((b) => b.textContent)).toEqual(['Remove']);
        act(() => root.unmount());
      }
    }

    root = createRoot(container);
    await show(NONE);
    expect(container.innerHTML).toBe('');
  });
});
