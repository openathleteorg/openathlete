// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ProfileTab } from './profile-tab';

const seen = vi.hoisted(() => ({ athleteIds: [] as number[] }));

// The card itself is tested on its own; here it is a marker that tells the
// tab mounts it, with the athlete whose weather it edits
vi.mock('@/components/menstrual-cycle', () => ({
  MenstrualSettingsCard: () => <div data-testid="menstrual-settings-card" />,
}));
vi.mock('@/components/weather-settings-card', () => ({
  WeatherSettingsCard: ({ athleteId }: { athleteId: number }) => {
    seen.athleteIds.push(athleteId);
    return <div data-testid="weather-settings-card" />;
  },
}));
vi.mock('@/components/session-validation-settings-card', () => ({
  SessionValidationSettingsCard: () => null,
}));
vi.mock('@/components/supporter-perks/accent-theme', () => ({
  AccentThemeSettings: () => null,
}));
vi.mock('./training-profile-section', () => ({
  TrainingProfileSection: () => null,
}));
vi.mock('./training-reminders-section', () => ({
  TrainingRemindersSection: () => null,
}));
vi.mock('./email-preferences-section', () => ({
  EmailPreferencesSection: () => null,
}));
vi.mock('./privacy-section', () => ({ PrivacySection: () => null }));
vi.mock('@/components/confirm-action', () => ({ ConfirmAction: () => null }));
vi.mock('@/components/hook-form', () => ({
  FormProvider: ({ children }: { children?: ReactNode }) => (
    <form>{children}</form>
  ),
  RHFTextField: () => null,
}));
vi.mock('@/components/hook-form/rhf-select', () => ({ RHFSelect: () => null }));
vi.mock('@/components/ui/select', () => ({ SelectItem: () => null }));
vi.mock('@/api/athlete', () => ({
  useGetMyAthleteQuery: () => ({ data: { athleteId: 24220 } }),
}));
vi.mock('@/api/subscription', () => ({
  useCurrentSubscription: () => ({ data: undefined }),
}));
vi.mock('@/api/user', () => ({
  useDeleteAccountMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useGetMeQuery: () => ({
    data: { unitSystem: 'METRIC', firstName: 'Dirk', lastName: 'R' },
  }),
  useUpdateAccountMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/contexts/auth', () => ({
  useAuthContext: () => ({
    user: { firstName: 'Dirk', lastName: 'R', unitSystem: 'METRIC' },
    logout: vi.fn(),
  }),
}));
vi.mock('@/utils/capacitor', () => ({
  getApiBaseUrl: () => 'http://localhost:3100',
  isCapacitor: () => false,
}));
vi.mock('@/utils/firebase-auth', () => ({
  revokeAppleSignIn: () => Promise.resolve(),
}));
vi.mock('@/utils/mobile-server', () => ({ openServerSelection: vi.fn() }));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let element: HTMLDivElement;
let cache: QueryClient;

beforeEach(() => {
  seen.athleteIds = [];
  cache = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  element = document.createElement('div');
  root = createRoot(element);
});
afterEach(() => {
  act(() => root.unmount());
  cache.clear();
});

/**
 * The card sat on /dashboard/settings/:athleteId for a while, a page no link
 * opens: the feature was built and no one could find it. The profile tab of
 * the settings is what the app actually links to, so this is where the card
 * must be mounted, with the athlete whose weather it edits.
 */
it('mounts the weather card in the profile tab', async () => {
  await act(async () => {
    root.render(
      <QueryClientProvider client={cache}>
        <ProfileTab />
      </QueryClientProvider>,
    );
  });
  expect(
    element.querySelector('[data-testid="weather-settings-card"]'),
  ).not.toBeNull();
  expect(new Set(seen.athleteIds)).toEqual(new Set([24220]));
});
