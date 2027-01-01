// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError, AxiosResponse } from 'axios';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeviceAccess } from '@openathlete/shared';

import { DeviceAccessSection } from './device-access-section';

const api = vi.hoisted(() => ({ getDevices: vi.fn(), removeDevice: vi.fn() }));
vi.mock('@/api/device-access/device-access.api', () => ({
  DeviceAccessAPI: api,
}));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const DAY_MS = 24 * 3600 * 1000;
const phone = (mcpGrantId: number, expiresInDays: number): DeviceAccess => ({
  mcpGrantId,
  name: `Phone ${mcpGrantId}`,
  createdAt: new Date('2026-12-01T10:00:00Z'),
  lastUsedAt: null,
  expiresAt: new Date(Date.now() + expiresInDays * DAY_MS),
});
const answer = (status: number) =>
  new AxiosError('', undefined, undefined, undefined, {
    status,
  } as AxiosResponse);

describe('Devices with access', () => {
  let element: HTMLDivElement;
  let root: Root;
  let cache: QueryClient;
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={cache}>
          <DeviceAccessSection />
        </QueryClientProvider>,
      );
    });
    await settle();
  };

  beforeEach(() => {
    vi.resetAllMocks();
    cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    element = document.createElement('div');
    document.body.append(element);
    root = createRoot(element);
  });
  afterEach(() => {
    act(() => root.unmount());
    element.remove();
    cache.clear();
  });

  it('tells an expired access from one that works', async () => {
    api.getDevices.mockResolvedValue([phone(1, 12), phone(2, -1)]);
    await render();
    const [working, expired] = element.querySelectorAll('[role="listitem"]');
    expect(working.textContent).not.toContain('device_access_expired');
    expect(expired.textContent).toContain('device_access_expired');
  });

  it('says when the list could not be loaded, but not on an older server', async () => {
    api.getDevices.mockRejectedValue(answer(500));
    await render();
    expect(element.textContent).toContain('offline_description');

    cache.clear();
    act(() => root.unmount());
    root = createRoot(element);
    api.getDevices.mockRejectedValue(answer(404));
    await render();
    expect(element.textContent).toBe('');
  });

  it('reads the list again when a removal fails', async () => {
    api.getDevices.mockResolvedValueOnce([phone(1, 12)]);
    // Removed from another device in the meantime
    api.removeDevice.mockRejectedValue(answer(404));
    api.getDevices.mockResolvedValue([]);
    await render();
    await act(async () =>
      element.querySelector<HTMLButtonElement>('button')!.click(),
    );
    const confirm = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ].find((button) => button.textContent === 'confirm')!;
    await act(async () => confirm.click());
    await settle();

    expect(toast.error).toHaveBeenCalledWith('device_access_remove_failed');
    expect(element.textContent).toBe('');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
