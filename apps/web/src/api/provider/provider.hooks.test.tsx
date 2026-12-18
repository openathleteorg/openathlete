// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

import { ProviderAPI } from './provider.api';
import {
  useGetConnectedProvidersQuery,
  useSetOAuthTokenMutation,
} from './provider.hooks';
import { providerKeys } from './provider.keys';

vi.mock('./provider.api', () => ({
  ProviderAPI: { setOAuthToken: vi.fn(), getConnectedProviders: vi.fn() },
}));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

it('shows the new connection on the page opened after the callback', async () => {
  // The app's defaults, and the list cached before leaving for the consent
  const cache = new QueryClient({
    defaultOptions: {
      queries: { staleTime: 5 * 60 * 1000, refetchOnMount: false },
    },
  });
  cache.setQueryData([providerKeys.getConnected], []);
  vi.mocked(ProviderAPI.setOAuthToken).mockResolvedValue(undefined as never);
  vi.mocked(ProviderAPI.getConnectedProviders).mockResolvedValue([
    { provider: 'STRAVA' },
  ] as never);

  let mutate!: ReturnType<typeof useSetOAuthTokenMutation>['mutateAsync'];
  let connected: unknown;
  const Callback = () => {
    mutate = useSetOAuthTokenMutation().mutateAsync;
    return null;
  };
  const Onboarding = () => {
    connected = useGetConnectedProvidersQuery().data;
    return null;
  };
  const root = createRoot(document.createElement('div'));
  const show = (page: React.ReactNode) =>
    act(async () =>
      root.render(
        <QueryClientProvider client={cache}>{page}</QueryClientProvider>,
      ),
    );

  await show(<Callback />);
  await act(async () => {
    await mutate({ provider: 'STRAVA', code: 'code' });
  });
  await show(<Onboarding />);

  await act(() =>
    vi.waitFor(() => expect(connected).toEqual([{ provider: 'STRAVA' }])),
  );
  root.unmount();
});
