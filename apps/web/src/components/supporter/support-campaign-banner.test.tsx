// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SupportCampaignBanner } from './support-campaign-banner';

type Campaign = {
  phase: 'running' | 'last-days';
  coveragePercent: number | null;
  banner: boolean;
} | null;

const mocks = vi.hoisted(() => ({
  channel: vi.fn<() => 'stripe' | 'app-store' | null>(() => 'stripe'),
  campaign: null as unknown,
  subscriptionLoaded: true,
  updateAccount: vi.fn(),
  setQueryData: vi.fn(),
  capture: vi.fn(),
  dialog: vi.fn(),
  space: 'ATHLETE',
}));

vi.mock('@/contexts/space', () => ({
  useSpaceContext: () => ({ space: mocks.space }),
}));

vi.mock('@/api/subscription', () => ({
  useCurrentSubscription: () => ({
    data: mocks.subscriptionLoaded
      ? { billingEnabled: true, supportCampaign: mocks.campaign }
      : undefined,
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
vi.mock('../paywall/paywall-dialog', () => ({
  PaywallDialog: (props: { open: boolean }) => {
    mocks.dialog(props);
    return props.open ? <div data-offer /> : null;
  },
}));
vi.mock('@/paraglide/messages', () => ({
  m: {
    support_campaign_banner: ({ pct }: { pct: number }) =>
      `Goal: cover the costs (${pct}% today)`,
    support_campaign_banner_no_figure: () => 'Goal: cover the costs',
    support_campaign_banner_reached: () => 'The costs are covered',
    support_campaign_last_days: () => 'Last week.',
    support_campaign_cta: () => 'Take part',
    ui_close: () => 'Close',
  },
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function render(campaign: Campaign) {
  mocks.campaign = campaign;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<SupportCampaignBanner />));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.channel.mockReturnValue('stripe');
  mocks.subscriptionLoaded = true;
  mocks.space = 'ATHLETE';
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const RUNNING = {
  phase: 'running',
  coveragePercent: 34,
  banner: true,
} as const;

const takePart = () =>
  [...container.querySelectorAll('button')].find(
    (item) => item.textContent === 'Take part',
  )!;

describe('SupportCampaignBanner', () => {
  it("asks nothing of a coach at work: Supporter is the athlete's plan", () => {
    mocks.space = 'COACH';
    render(RUNNING);

    expect(container.textContent).toBe('');
  });

  it('shows the share of the costs covered and opens the offer on the spot, naming itself', () => {
    render(RUNNING);

    expect(container.textContent).toContain(
      'Goal: cover the costs (34% today)',
    );
    expect(container.textContent).not.toContain('Last week.');
    // No detour through the settings: most never reached the offer there
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('[data-offer]')).toBeNull();
    act(() => takePart().click());
    expect(container.querySelector('[data-offer]')).not.toBeNull();
    expect(mocks.dialog).toHaveBeenLastCalledWith(
      expect.objectContaining({
        open: true,
        reason: 'support',
        analyticsSource: 'campaign_banner',
      }),
    );
    // Never a count of Supporters while they are few
    expect(container.querySelector('[data-supporter-gauge]')).toBeNull();
  });

  it('says so in the last days, and when the costs are covered or unknown', () => {
    render({ ...RUNNING, phase: 'last-days' });
    expect(container.textContent).toContain('Last week.');
    act(() => root.unmount());

    render({ ...RUNNING, coveragePercent: 100 });
    expect(container.textContent).toContain('The costs are covered');
    act(() => root.unmount());

    render({ ...RUNNING, coveragePercent: null });
    expect(container.textContent).toContain('Goal: cover the costs');
    expect(container.textContent).not.toContain('%');
  });

  it('shows nothing outside a campaign, once closed, or before the answer', () => {
    render(null);
    expect(container.innerHTML).toBe('');
    act(() => root.unmount());

    render({ ...RUNNING, banner: false });
    expect(container.innerHTML).toBe('');
    act(() => root.unmount());

    mocks.subscriptionLoaded = false;
    render(RUNNING);
    expect(container.innerHTML).toBe('');
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('never shows in a build that sells nothing', () => {
    mocks.channel.mockReturnValue(null);
    render(RUNNING);
    expect(container.innerHTML).toBe('');
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('shows in the iOS app, which sells Supporter', () => {
    mocks.channel.mockReturnValue('app-store');
    render(RUNNING);
    expect(container.textContent).toContain('Take part');
  });

  it('closes at once and tells the server, which dates it', () => {
    render(RUNNING);
    act(() =>
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Close"]')!
        .click(),
    );

    expect(mocks.updateAccount).toHaveBeenCalledWith({
      supportCampaignDismissed: true,
    });
    const [key, update] = mocks.setQueryData.mock.calls[0];
    expect(key).toEqual(['subscription', 'current']);
    expect(
      update({ billingEnabled: true, supportCampaign: RUNNING }),
    ).toMatchObject({ supportCampaign: { banner: false } });
  });

  it('reports the click with its source', () => {
    render(RUNNING);
    act(() => takePart().click());
    expect(mocks.capture).toHaveBeenCalledWith('supporter_nudge_clicked', {
      source: 'campaign_banner',
    });
  });
});
