// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SupportReminder } from './support-reminder';

const DAY = 24 * 3600 * 1000;

const mocks = vi.hoisted(() => ({
  subscription: {} as Record<string, unknown>,
}));

vi.mock('@/api/subscription', () => ({
  useCurrentSubscription: () => ({ data: mocks.subscription }),
  useSupporterCountQuery: () => ({ data: undefined }),
}));
vi.mock('@/api/provider', () => ({
  // Data imported two months ago: the reminder may ask
  useGetConnectedProvidersQuery: () => ({
    data: [
      { fullImportCompletedAt: new Date(Date.now() - 60 * DAY).toISOString() },
    ],
  }),
}));
vi.mock('@/api/user', () => ({
  useGetMeQuery: () => ({
    data: {
      createdAt: new Date(Date.now() - 90 * DAY).toISOString(),
      supportReminderDismissedAt: null,
      supportReminderDismissCount: 0,
    },
  }),
  useUpdateAccountMutation: () => ({ mutate: vi.fn() }),
}));
vi.mock('@/api/user/user.keys', () => ({ userKeys: { getMe: 'me' } }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ setQueryData: vi.fn() }),
}));
vi.mock('@/components/ui/sidebar', () => ({
  useSidebar: () => ({ state: 'expanded', isMobile: false }),
}));
vi.mock('@/utils/capacitor', () => ({ purchaseChannel: () => 'stripe' }));
vi.mock('react-router-dom', () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock('@/routes/paths', () => ({ getPath: () => '/dashboard/settings' }));
vi.mock('../supporter/supporter-goal', () => ({ SupporterGauge: () => null }));
vi.mock('@/paraglide/messages', () => ({
  m: {
    support_reminder_supporter_text: () =>
      'OpenAthlete lives on its Supporters',
    supporter_cta: () => 'Become a Supporter',
    support_reminder_later: () => 'Later',
    support_reminder_dismiss: () => 'Dismiss',
    support_reminder_text: () => 'Buy us a coffee',
    buy_me_a_coffee: () => 'Coffee',
  },
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = () => act(() => root.render(<SupportReminder />));

describe('SupportReminder', () => {
  it('asks a free account to become a Supporter', () => {
    mocks.subscription = {
      billingEnabled: true,
      plan: 'FREE',
      status: 'ACTIVE',
      supporterPerks: false,
    };
    render();
    expect(container.textContent).toContain('Become a Supporter');
  });

  it('asks nothing during the Coach trial, which gives the perks already', () => {
    mocks.subscription = {
      billingEnabled: true,
      plan: 'FREE',
      status: 'ACTIVE',
      supporterPerks: true,
    };
    render();
    expect(container.textContent).toBe('');
  });
});
