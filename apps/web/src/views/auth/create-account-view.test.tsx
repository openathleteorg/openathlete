// @vitest-environment jsdom
import { waitUntil } from '@/utils/test/wait-until';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CreateAccountView } from './create-account-view';

const api = vi.hoisted(() => ({
  createAccount: vi.fn(),
  login: vi.fn(),
  toastError: vi.fn(),
  joinLinkInfo: vi.fn(),
}));

vi.mock('@/api/coach-join-link/coach-join-link.api', () => ({
  CoachJoinLinkAPI: { getInfo: api.joinLinkInfo },
}));

vi.mock('@/api/user/user.api', () => ({
  UserAPI: { createAccount: api.createAccount },
}));
vi.mock('@/api/auth/auth.api', () => ({
  AuthAPI: { login: api.login, verifyInvitation: vi.fn() },
}));
vi.mock('sonner', () => ({ toast: { error: api.toastError } }));
vi.mock('@/contexts/auth', () => ({
  useAuthContext: () => ({ initialize: vi.fn() }),
}));
vi.mock('posthog-js/react', () => ({ usePostHog: () => undefined }));
vi.mock('@/views/auth/oauth-buttons', () => ({ OAuthButtons: () => null }));
// The app is shown in Spanish.
vi.mock('@/paraglide/runtime', () => ({ getLocale: () => 'es' }));
// Every message renders as its key.
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_target, key) => () => String(key) }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const httpError = (status: number) =>
  Object.assign(new Error(`HTTP ${status}`), {
    isAxiosError: true,
    response: { status, data: {} },
  });

describe('CreateAccountView', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <CreateAccountView />
          </MemoryRouter>
        </QueryClientProvider>,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const signUp = async () => {
    await act(async () => {
      for (const [name, value] of Object.entries({
        firstName: 'Ana',
        lastName: 'Runner',
        email: 'ana@example.test',
        password: 'long enough password',
      })) {
        const input = container.querySelector<HTMLInputElement>(
          `input[name="${name}"]`,
        )!;
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          'value',
        )!.set!.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        );
    });
    // Validation and the requests resolve asynchronously.
    await waitUntil(() => api.toastError.mock.calls.length > 0);
  };

  it('says when the email already has an account', async () => {
    api.createAccount.mockRejectedValue(httpError(409));
    await signUp();
    expect(api.createAccount.mock.calls[0][0]).toMatchObject({
      email: 'ana@example.test',
    });
    expect(api.toastError).toHaveBeenCalledWith('signup_email_exists');
    expect(api.login).not.toHaveBeenCalled();
  });

  it('signs up in the language the app is shown in', async () => {
    api.createAccount.mockRejectedValue(httpError(500));
    await signUp();
    expect(api.createAccount.mock.calls[0][0]).toMatchObject({
      language: 'ES',
    });
  });

  it('reports other sign-up failures', async () => {
    api.createAccount.mockRejectedValue(httpError(500));
    await signUp();
    expect(api.toastError).toHaveBeenCalledWith('signup_failed');
  });

  it('reports a failed sign-in after the account is created', async () => {
    api.createAccount.mockResolvedValue({ userId: 1 });
    api.login.mockRejectedValue(httpError(500));
    await signUp();
    expect(api.login).toHaveBeenCalled();
    expect(api.toastError).toHaveBeenCalledWith('signup_login_failed');
  });
});

describe("CreateAccountView after a coach's link page", () => {
  const token = 'abcdefghijklmnopqrstuv';
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <CreateAccountView />
          </MemoryRouter>
        </QueryClientProvider>,
      ),
    );
  };

  beforeEach(() => vi.clearAllMocks());

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
  });

  it('keeps saying which coach the account is for', async () => {
    localStorage.setItem('openathlete-pending-coach-join', token);
    api.joinLinkInfo.mockResolvedValue({ coachName: 'Ana L.' });
    await render();
    await waitUntil(() =>
      container.textContent!.includes('create_account_for_coach'),
    );
    expect(api.joinLinkInfo).toHaveBeenCalledWith(token);
  });

  it('asks nothing and names nobody without a link', async () => {
    await render();
    expect(container.textContent).toContain('enter_details_to_create_account');
    expect(api.joinLinkInfo).not.toHaveBeenCalled();
  });
});
