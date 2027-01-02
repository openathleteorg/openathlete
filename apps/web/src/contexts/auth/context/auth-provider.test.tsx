// @vitest-environment jsdom
import { AxiosError } from 'axios';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthConsumer } from './auth-consumer';
import { AuthProvider } from './auth-provider';

const api = vi.hoisted(() => ({ getMe: vi.fn() }));
vi.mock('@/api/user', () => ({ UserAPI: api }));
vi.mock('@/utils/push-notifications', () => ({
  initializePushNotifications: () => Promise.resolve(),
  sendPendingTokenIfAny: () => undefined,
  unregisterPushNotifications: () => undefined,
}));
vi.mock('posthog-js', () => ({
  default: { identify: vi.fn(), capture: vi.fn(), reset: vi.fn() },
}));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const offline = () =>
  new AxiosError('Network Error', AxiosError.ERR_NETWORK, undefined);
const user = { userId: 1, roles: ['ATHLETE'], language: 'EN' };
const answered = (status: number) =>
  new AxiosError('Failed', AxiosError.ERR_BAD_RESPONSE, undefined, null, {
    status,
    statusText: '',
    data: {},
    headers: {},
    config: {} as never,
  });

describe('auth start without a connection', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    api.getMe.mockReset();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });
  const start = () =>
    act(async () =>
      root.render(
        <AuthProvider>
          <AuthConsumer>
            <p>app</p>
          </AuthConsumer>
        </AuthProvider>,
      ),
    );
  const text = () => container.textContent ?? '';

  it('shows the offline screen instead of signing out, and retries', async () => {
    api.getMe.mockRejectedValueOnce(offline()).mockResolvedValue(user);
    await start();
    expect(text()).toContain('offline_title');
    expect(text()).not.toContain('app');

    await act(async () => container.querySelector('button')!.click());
    expect(text()).toBe('app');
  });

  it('retries by itself once back online', async () => {
    api.getMe.mockRejectedValueOnce(offline()).mockResolvedValue(user);
    await start();
    expect(text()).toContain('offline_title');

    await act(async () => window.dispatchEvent(new Event('online')));
    expect(text()).toBe('app');
  });

  it('keeps the session on a 429 or a server error, and asks again later', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      localStorage.setItem('refresh_token', 'kept');
      api.getMe
        .mockRejectedValueOnce(answered(429))
        .mockRejectedValueOnce(answered(503))
        .mockResolvedValue(user);
      await start();
      expect(text()).toContain('offline_title');
      expect(localStorage.getItem('refresh_token')).toBe('kept');

      await act(async () => vi.advanceTimersByTime(30_000));
      expect(text()).toContain('offline_title');
      await act(async () => vi.advanceTimersByTime(30_000));
      expect(text()).toBe('app');
    } finally {
      vi.useRealTimers();
      localStorage.clear();
    }
  });

  it.each([429, 503])(
    'lets a visitor without a session reach the app on a %i',
    async (status) => {
      api.getMe.mockRejectedValue(answered(status));
      await start();
      expect(text()).toBe('app');
    },
  );

  it('still treats an answered failure as signed out', async () => {
    api.getMe.mockRejectedValue(
      new AxiosError(
        'Unauthorized',
        AxiosError.ERR_BAD_REQUEST,
        undefined,
        null,
        {
          status: 401,
          statusText: '',
          data: {},
          headers: {},
          config: {} as never,
        },
      ),
    );
    await start();
    expect(text()).toBe('app');
  });
});
