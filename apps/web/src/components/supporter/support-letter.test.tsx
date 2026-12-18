// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SupportLetter } from './support-letter';

const mocks = vi.hoisted(() => ({
  channel: vi.fn<() => 'stripe' | 'app-store' | 'play-store' | null>(
    () => 'stripe',
  ),
  campaign: null as unknown,
  oncePaymentAvailable: true,
  announcement: 'none' as 'none' | 'loading' | 'showing',
  pathname: '/dashboard',
  firstName: 'Ana' as string | undefined,
  updateAccount: vi.fn(),
  navigate: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@/api/subscription', () => ({
  useCurrentSubscription: () => ({
    data: {
      billingEnabled: true,
      oncePaymentAvailable: mocks.oncePaymentAvailable,
      supportCampaign: mocks.campaign,
    },
  }),
}));
vi.mock('@/api/user', () => ({
  useGetMeQuery: () => ({ data: { firstName: mocks.firstName } }),
  useUpdateAccountMutation: () => ({ mutate: mocks.updateAccount }),
}));
vi.mock('../year-review/year-review-context', () => ({
  useYearReviewContext: () => ({ announcement: mocks.announcement }),
}));
vi.mock('@/utils/capacitor', () => ({ purchaseChannel: mocks.channel }));
vi.mock('posthog-js/react', () => ({
  usePostHog: () => ({ capture: mocks.capture }),
}));
vi.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: mocks.pathname }),
  useNavigate: () => mocks.navigate,
}));
vi.mock('@/routes/paths', () => ({
  getPath: (path: string[]) => `/${path.join('/')}`,
}));
vi.mock('@/paraglide/runtime', () => ({ getLocale: () => 'en' }));
vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));
vi.mock('@/paraglide/messages', () => ({
  m: {
    support_letter_title: () => 'Why you will never see an ad',
    support_letter_greeting: ({ name }: { name: string }) => `Hi ${name},`,
    support_letter_intro: () => 'I am Tristan.',
    support_letter_synced: ({ count }: { count: string }) =>
      `We synced ${count} of your activities.`,
    support_letter_funded: () => 'Supporters pay for it.',
    support_letter_coverage: ({ pct }: { pct: number }) =>
      `They cover ${pct}% of the costs.`,
    support_letter_ask: ({ nextYear }: { nextYear: number }) =>
      `Help it stay independent in ${nextYear}.`,
    support_letter_price_year: ({ year }: { year: string }) =>
      `${year} for the year.`,
    support_letter_price_year_or_once: ({
      year,
      once,
    }: {
      year: string;
      once: string;
    }) => `${year} for the year, or ${once} once.`,
    support_letter_cta: ({ nextYear }: { nextYear: number }) =>
      `I support OpenAthlete for ${nextYear}`,
    support_letter_thanks: () => 'Thank you for being here,',
    support_letter_decline: () => 'Not this year',
    support_letter_news: () => 'In November: the iPhone app.',
    support_letter_coach: ({ free, days }: { free: number; days: number }) =>
      `P.S. Coaching is free for ${free} athletes, try Coach for ${days} days.`,
    support_letter_coach_link: () => 'OpenAthlete for coaches',
    support_letter_follow: () => 'Follow OpenAthlete on',
    support_letter_and: () => 'and',
  },
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const LETTER = { activities: 1234, nextYear: 2027 };
const campaign = (letter: typeof LETTER | null = LETTER) => ({
  phase: 'running',
  coveragePercent: 34,
  banner: true,
  letter,
});

let container: HTMLDivElement;
let root: Root;

function render() {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<SupportLetter />));
}
/** Past the moment the letter lets the page settle */
const settle = () => act(() => vi.advanceTimersByTime(1500));
const rerender = () => act(() => root.render(<SupportLetter />));
const button = (name: string) =>
  [...container.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(name),
  )!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mocks.channel.mockReturnValue('stripe');
  mocks.campaign = campaign();
  mocks.oncePaymentAvailable = true;
  mocks.announcement = 'none';
  mocks.pathname = '/dashboard';
  mocks.firstName = 'Ana';
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('SupportLetter', () => {
  it('comes up once the page has settled, signed, with the year of its reader', () => {
    render();
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    settle();
    const text = container.textContent;
    expect(text).toContain('Why you will never see an ad');
    expect(text).toContain('Hi Ana,');
    expect(text).toContain(
      'We synced 1,234 of your activities. Supporters pay for it. They cover 34% of the costs.',
    );
    expect(text).toContain(
      'Help it stay independent in 2027. €50 for the year, or €50 once.',
    );
    expect(text).toContain('Thank you for being here,');
    expect(text).toContain('Tristan');
  });

  it('is recorded as seen the moment it shows, and reported once', () => {
    render();
    settle();

    expect(mocks.updateAccount).toHaveBeenCalledTimes(1);
    expect(mocks.updateAccount).toHaveBeenCalledWith({
      supportLetterSeen: true,
    });
    expect(mocks.capture).toHaveBeenCalledWith('supporter_nudge_viewed', {
      source: 'support_letter',
    });

    // The server stops sending it: it stays on screen, and is not shown again
    mocks.campaign = campaign(null);
    rerender();
    settle();
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(mocks.updateAccount).toHaveBeenCalledTimes(1);
  });

  it('leads to the offer, naming itself', () => {
    render();
    settle();
    act(() => button('I support OpenAthlete for 2027').click());

    expect(mocks.capture).toHaveBeenCalledWith('supporter_nudge_clicked', {
      source: 'support_letter',
    });
    expect(mocks.navigate).toHaveBeenCalledWith(
      '/dashboard/settings?tab=subscription&source=support_letter',
    );
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('closes on "Not this year", for good', () => {
    render();
    settle();
    act(() => button('Not this year').click());

    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(mocks.navigate).not.toHaveBeenCalled();
    rerender();
    settle();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('leaves out what it does not know, and the one-time payment while it cannot be paid', () => {
    mocks.campaign = {
      ...campaign({ activities: 0, nextYear: 2027 }),
      coveragePercent: null,
    };
    mocks.oncePaymentAvailable = false;
    mocks.firstName = undefined;
    render();
    settle();

    const text = container.textContent;
    expect(text).not.toContain('synced');
    expect(text).not.toContain('cover');
    expect(text).not.toContain('Hi');
    expect(text).toContain('€50 for the year.');
    expect(text).not.toContain('once');
  });

  it('names no price in the iOS app, where the App Store has its own', () => {
    mocks.channel.mockReturnValue('app-store');
    render();
    settle();

    expect(container.textContent).toContain(
      'Help it stay independent in 2027.',
    );
    expect(container.textContent).not.toContain('€');
  });

  it('tells the news, then the Coach offer and where to follow the project', () => {
    render();
    settle();

    expect(container.textContent).toContain('In November: the iPhone app.');
    expect(container.textContent).toContain(
      'Coaching is free for 5 athletes, try Coach for 30 days.',
    );
    const hrefs = [...container.querySelectorAll('a')].map((a) => a.href);
    expect(hrefs).toEqual([
      // The website of the environment, in English at its root
      expect.stringMatching(/^https?:\/\/[^/]+\/coaches$/),
      'https://www.youtube.com/@openathlete',
      'https://www.instagram.com/openathleteorg/',
    ]);
  });

  it('names no Coach plan in the mobile apps', () => {
    mocks.channel.mockReturnValue('play-store');
    render();
    settle();

    expect(container.textContent).not.toContain('Coach');
    expect(container.textContent).toContain('YouTube');
    expect(container.textContent).toContain('Instagram');
  });

  it('never shows in a build that sells nothing', () => {
    mocks.channel.mockReturnValue(null);
    render();
    settle();

    expect(container.textContent).toBe('');
    expect(mocks.updateAccount).not.toHaveBeenCalled();
  });

  it('is not shown when the server owes none, nor during the onboarding', () => {
    mocks.campaign = campaign(null);
    render();
    settle();
    expect(container.textContent).toBe('');

    act(() => root.unmount());
    mocks.campaign = campaign();
    mocks.pathname = '/dashboard/onboarding/sports';
    render();
    settle();
    expect(container.textContent).toBe('');
    expect(mocks.updateAccount).not.toHaveBeenCalled();
  });

  it('waits for another visit when the year review is being announced', () => {
    mocks.announcement = 'showing';
    render();
    settle();
    expect(container.textContent).toBe('');

    // The announcement is closed: still not on top of it in this visit
    mocks.announcement = 'none';
    rerender();
    settle();
    expect(container.textContent).toBe('');
    expect(mocks.updateAccount).not.toHaveBeenCalled();
  });

  it('only waits while it is not known whether a year review is announced', () => {
    mocks.announcement = 'loading';
    render();
    settle();
    expect(container.textContent).toBe('');

    // No review to announce after all: the letter comes
    mocks.announcement = 'none';
    rerender();
    settle();
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  });
});
