// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SupporterValueCard } from './supporter-value-card';

type Card = {
  moment: 'import_done' | 'watch_sessions_10' | 'active_30d';
  coveragePercent: number | null;
} | null;

const mocks = vi.hoisted(() => ({
  channel: vi.fn<() => 'stripe' | 'app-store' | null>(() => 'stripe'),
  card: null as unknown,
  updateAccount: vi.fn(),
  setQueryData: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@/api/subscription', () => ({
  useCurrentSubscription: () => ({
    data: { billingEnabled: true, supporterValueCard: mocks.card },
  }),
}));
vi.mock('@/api/subscription/subscription.keys', () => ({
  subscriptionKeys: { current: () => ['subscription', 'current'] },
}));
vi.mock('@/api/user', () => ({
  useUpdateAccountMutation: () => ({ mutate: mocks.updateAccount }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ setQueryData: mocks.setQueryData }),
}));
vi.mock('@/utils/capacitor', () => ({ purchaseChannel: mocks.channel }));
vi.mock('posthog-js/react', () => ({
  usePostHog: () => ({ capture: mocks.capture }),
}));
vi.mock('react-router-dom', () => ({
  Link: ({
    to,
    children,
    ...props
  }: {
    to: string;
    children: React.ReactNode;
  }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/routes/paths', () => ({ getPath: () => '/dashboard/settings' }));
vi.mock('@/paraglide/messages', () => ({
  m: {
    supporter_value_import_done: () => 'Your history is in.',
    supporter_value_watch_sessions_10: () => '10 sessions sent.',
    supporter_value_active_30d: () => 'A month of training.',
    supporter_value_coverage: ({ pct }: { pct: number }) =>
      `Supporters cover ${pct}%.`,
    supporter_value_reached: () => 'The costs are covered.',
    supporter_value_no_figure: () => 'Supporters keep it going.',
    supporter_cta: () => 'Become a Supporter',
    ui_close: () => 'Close',
  },
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function render(card: Card) {
  mocks.card = card;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<SupporterValueCard />));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.channel.mockReturnValue('stripe');
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const IMPORT = { moment: 'import_done', coveragePercent: 34 } as const;

describe('SupporterValueCard', () => {
  it('names the moment and the share of the costs covered, and leads to the offer', () => {
    render(IMPORT);
    expect(container.textContent).toContain('Your history is in.');
    expect(container.textContent).toContain('Supporters cover 34%.');
    const link = container.querySelector('a')!;
    expect(link.textContent).toBe('Become a Supporter');
    expect(link.getAttribute('href')).toBe(
      '/dashboard/settings?tab=subscription&source=value_moment',
    );
    expect(mocks.capture).toHaveBeenCalledWith('supporter_nudge_viewed', {
      source: 'value_moment',
      moment: 'import_done',
    });
  });

  it('words each moment and coverage', () => {
    render({ moment: 'watch_sessions_10', coveragePercent: 100 });
    expect(container.textContent).toContain('10 sessions sent.');
    expect(container.textContent).toContain('The costs are covered.');
    act(() => root.unmount());

    render({ moment: 'active_30d', coveragePercent: null });
    expect(container.textContent).toContain('A month of training.');
    expect(container.textContent).not.toContain('%');
  });

  it('shows nothing when none is due, or in a build that sells nothing', () => {
    render(null);
    expect(container.innerHTML).toBe('');
    act(() => root.unmount());

    mocks.channel.mockReturnValue(null);
    render(IMPORT);
    expect(container.innerHTML).toBe('');
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('closes at once and tells the server, which dates it', () => {
    render(IMPORT);
    act(() =>
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Close"]')!
        .click(),
    );
    expect(mocks.updateAccount).toHaveBeenCalledWith({
      supporterValueCardDismissed: true,
    });
    const [key, update] = mocks.setQueryData.mock.calls[0];
    expect(key).toEqual(['subscription', 'current']);
    expect(update({ supporterValueCard: IMPORT })).toMatchObject({
      supporterValueCard: null,
    });
  });

  it('reports the click with its source and moment, and counts it as closed', () => {
    render(IMPORT);
    container.addEventListener('click', (event) => event.preventDefault());
    act(() => container.querySelector('a')!.click());
    expect(mocks.capture).toHaveBeenCalledWith('supporter_nudge_clicked', {
      source: 'value_moment',
      moment: 'import_done',
    });
    expect(mocks.updateAccount).toHaveBeenCalledWith({
      supporterValueCardDismissed: true,
    });
  });
});
