// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentSupportCard } from './agent-support-card';

const mocks = vi.hoisted(() => ({
  channel: vi.fn<() => 'stripe' | 'app-store' | 'play-store' | null>(),
  subscription: undefined as unknown,
  connections: [] as unknown[],
  capture: vi.fn(),
  dialog: vi.fn(),
}));

vi.mock('@/api/subscription', () => ({
  useCurrentSubscription: () => ({ data: mocks.subscription }),
}));
vi.mock('@/api/mcp', () => ({
  useMcpConnectionsQuery: () => ({ data: mocks.connections }),
}));
vi.mock('@/utils/capacitor', () => ({ purchaseChannel: mocks.channel }));
vi.mock('@/utils/supporter', () => ({
  hasSupporterPerks: (subscription: { supporterPerks: boolean }) =>
    subscription.supporterPerks,
  isActiveSupporter: (subscription: { paid: boolean }) => subscription.paid,
}));
vi.mock('posthog-js/react', () => ({
  usePostHog: () => ({ capture: mocks.capture }),
}));
vi.mock('../paywall/paywall-dialog', () => ({
  PaywallDialog: (props: { open: boolean }) => {
    mocks.dialog(props);
    return props.open ? <div data-offer /> : null;
  },
}));
vi.mock('@/paraglide/messages', () => ({
  m: {
    mcp_support_card: () => 'Connecting agents is free.',
    supporter_cta: () => 'Become a Supporter',
    ui_close: () => 'Close',
  },
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const FREE = { billingEnabled: true, supporterPerks: false, paid: false };

let container: HTMLDivElement;
let root: Root;

function render() {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<AgentSupportCard />));
}

const button = (name: string) =>
  [...container.querySelectorAll('button')].find(
    (item) => (item.getAttribute('aria-label') ?? item.textContent) === name,
  )!;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.channel.mockReturnValue('stripe');
  mocks.subscription = FREE;
  mocks.connections = [{ mcpGrantId: 1 }];
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('AgentSupportCard', () => {
  it('says who pays, reports the view and the click, and opens the offer', () => {
    render();

    expect(container.textContent).toContain('Connecting agents is free.');
    expect(mocks.capture).toHaveBeenCalledWith('supporter_nudge_viewed', {
      source: 'agent_connected',
    });
    act(() => button('Become a Supporter').click());
    expect(mocks.capture).toHaveBeenCalledWith('supporter_nudge_clicked', {
      source: 'agent_connected',
    });
    expect(container.querySelector('[data-offer]')).not.toBeNull();
    expect(mocks.dialog).toHaveBeenLastCalledWith(
      expect.objectContaining({
        reason: 'support',
        analyticsSource: 'agent_connected',
      }),
    );
  });

  it('closes for good', () => {
    render();
    act(() => button('Close').click());
    expect(container.innerHTML).toBe('');
    act(() => root.unmount());

    render();
    expect(container.innerHTML).toBe('');
  });

  it.each([
    ['no agent is connected', () => (mocks.connections = [])],
    ['the answer is not there yet', () => (mocks.subscription = undefined)],
    [
      'the instance sells nothing',
      () => (mocks.subscription = { ...FREE, billingEnabled: false }),
    ],
    [
      'the user has the Supporter rights',
      () => (mocks.subscription = { ...FREE, supporterPerks: true }),
    ],
    [
      'the user pays for a plan',
      () => (mocks.subscription = { ...FREE, paid: true }),
    ],
    ['the App Store sells', () => mocks.channel.mockReturnValue('app-store')],
    ['Google Play sells', () => mocks.channel.mockReturnValue('play-store')],
    ['the build sells nothing', () => mocks.channel.mockReturnValue(null)],
  ])('shows nothing when %s', (_, given) => {
    given();
    render();
    expect(container.innerHTML).toBe('');
    expect(mocks.capture).not.toHaveBeenCalled();
  });
});
