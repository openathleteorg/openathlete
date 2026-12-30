// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BillingInterval, Offer } from '@openathlete/shared';

import { CoachOffer } from '../paywall/coach-offer';
import {
  CoachLimitNotice,
  CoachTrialDialog,
  FreeAthleteSlots,
} from './coach-trial';
import { MigrationHelp } from './migration-help';

type Trial = { status: string; endsAt: Date | null; unseen: boolean };

const mocks = vi.hoisted(() => ({
  channel: vi.fn<() => 'stripe' | 'app-store' | 'play-store' | null>(
    () => 'stripe',
  ),
  subscription: {} as Record<string, unknown>,
  checkout: vi.fn(),
  markSeen: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
  capture: vi.fn(),
  announcement: 'none',
  migrationHelp: false,
  requestHelp: vi.fn(),
}));

vi.mock('@/api/subscription', () => ({
  useCurrentSubscription: () => ({ data: mocks.subscription }),
  useCreateCheckout: () => ({ mutateAsync: mocks.checkout, isPending: false }),
  useMarkCoachTrialSeen: () => ({ mutate: mocks.markSeen }),
}));
vi.mock('@/api/instance', () => ({
  useInstanceInfoQuery: () => ({
    data: { migrationHelp: mocks.migrationHelp },
  }),
}));
vi.mock('@/api/user', () => ({
  useGetMeQuery: () => ({ data: { coachCurrentTool: 'NOLIO' } }),
}));
vi.mock('@/api/migration', () => ({
  useRequestMigrationHelpMutation: () => ({
    mutate: mocks.requestHelp,
    isPending: false,
  }),
}));
vi.mock('@/utils/capacitor', () => ({ purchaseChannel: mocks.channel }));
vi.mock('../year-review/year-review-context', () => ({
  useYearReviewContext: () => ({ announcement: mocks.announcement }),
}));
vi.mock('posthog-js/react', () => ({
  usePostHog: () => ({ capture: mocks.capture }),
}));
vi.mock('sonner', () => ({ toast: mocks.toast }));
vi.mock('@/paraglide/runtime', () => ({ getLocale: () => 'en' }));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      // Each message as its key and its parameters: "key{a:1}"
      get: (_, key: string) => (params?: Record<string, unknown>) =>
        params ? `${key}${JSON.stringify(params)}` : key,
    },
  ),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function render(node: React.ReactNode) {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<MemoryRouter>{node}</MemoryRouter>));
}

const coaching = (trial: Partial<Trial> = {}, over: object = {}) => ({
  athletes: 5,
  waitingAthletes: 0,
  legacy: false,
  plansAvailable: true,
  trial: { status: 'available', endsAt: null, unseen: false, ...trial },
  ...over,
});

/** A free coach on an instance that sells subscriptions */
const free = (over: object = {}) => ({
  plan: 'FREE',
  status: 'active',
  entitled: true,
  provider: null,
  billingInterval: null,
  maxAthletes: 5,
  termsAtCheckout: false,
  coaching: coaching(),
  ...over,
});

const click = (selector: string) =>
  act(async () => {
    (document.body.querySelector(selector) as HTMLElement).click();
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.channel.mockReturnValue('stripe');
  mocks.subscription = free();
  mocks.announcement = 'none';
  mocks.migrationHelp = false;
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

describe('MigrationHelp', () => {
  it('opens the import from another platform', async () => {
    await render(<MigrationHelp />);
    expect(
      container.querySelector('[data-migration-help] a')?.getAttribute('href'),
    ).toBe('/dashboard/migration?from=coach_offer');
  });

  it('closes the dialog that shows it when followed', async () => {
    const onNavigate = vi.fn();
    await render(<MigrationHelp onNavigate={onNavigate} />);
    await click('[data-migration-help] a');
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it('offers nothing more on an instance without a team to help', async () => {
    await render(<MigrationHelp />);
    expect(container.querySelector('[data-migration-help-with-us]')).toBeNull();
  });

  it('offers to do it with the team, and sends where it was asked', async () => {
    mocks.migrationHelp = true;
    await render(<MigrationHelp source="coach_trial" />);
    const button = container.querySelector('[data-migration-help-with-us]');
    expect(button?.textContent).toBe('coach_migration_help_with_us');

    await click('[data-migration-help-with-us]');
    const dialog = document.body.querySelector('[data-migration-help-dialog]');
    expect(dialog).not.toBeNull();
    // The tool named during the onboarding is already chosen
    const input = dialog!.querySelector('input[type="number"]')!;
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!;
      setValue.call(input, '12');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const chips = [...dialog!.querySelectorAll('[role="group"] button')];
    await act(async () => {
      (chips.at(-2) as HTMLElement).click();
    });
    const send = [...dialog!.querySelectorAll('button')].find(
      (b) => b.textContent === 'onboarding_help_send',
    )!;
    await act(async () => send.click());
    expect(mocks.requestHelp).toHaveBeenCalledWith(
      {
        tool: 'NOLIO',
        athleteCount: 12,
        hasExport: true,
        source: 'coach_trial',
      },
      expect.anything(),
    );
  });
});

describe('CoachOffer', () => {
  it('says that nothing is charged before the end of a running trial', async () => {
    const endsAt = new Date(Date.now() + 20 * 86_400_000);
    mocks.subscription = free({
      maxAthletes: 15,
      coaching: coaching({ status: 'running', endsAt }),
    });
    await render(<CoachOffer analyticsSource="test" />);
    expect(
      container.querySelector('[data-coach-no-charge]')?.textContent,
    ).toMatch(/^coach_offer_no_charge_until\{"date":".+"\}$/);
  });

  it('says nothing of it when the trial ends too soon for Stripe to wait', async () => {
    mocks.subscription = free({
      maxAthletes: 15,
      coaching: coaching({
        status: 'running',
        endsAt: new Date(Date.now() + 24 * 3_600_000),
      }),
    });
    await render(<CoachOffer analyticsSource="test" />);
    expect(container.querySelector('[data-coach-no-charge]')).toBeNull();
  });

  it('starts a first Coach plan with 30 days without a charge, and says the price that follows', async () => {
    await render(<CoachOffer analyticsSource="test" />);
    expect(
      container.querySelector('[data-coach-subscribe]')?.textContent,
    ).toContain(
      'coach_offer_cta_free_days{"plan":"plan_coach_name","days":30}',
    );
    expect(
      container.querySelector('[data-coach-no-charge]')?.textContent,
    ).toMatch(/^coach_offer_free_days_note\{"date":".+","price":".+"\}$/);
    expect(container.textContent).toContain('coach_terms_consent_trial');
  });

  it('offers no free days to a coach who already had them', async () => {
    mocks.subscription = free({ coaching: coaching({ status: 'over' }) });
    await render(<CoachOffer analyticsSource="test" />);
    expect(
      container.querySelector('[data-coach-subscribe]')?.textContent,
    ).toContain('coach_offer_cta{');
    expect(container.querySelector('[data-coach-no-charge]')).toBeNull();
    expect(container.textContent).toContain('supporter_terms_consent');
  });

  it('shows Coach then Coach Pro at the prices of the offers table', async () => {
    await render(<CoachOffer analyticsSource="test" />);
    const plans = [...container.querySelectorAll('[data-coach-plan]')];
    expect(plans.map((plan) => plan.getAttribute('data-coach-plan'))).toEqual([
      Offer.COACH,
      Offer.COACH_PRO,
    ]);
    // Yearly first
    expect(plans[0].textContent).toContain(
      'supporter_price_year{"price":"120"}',
    );
    expect(plans[1].textContent).toContain(
      'supporter_price_year{"price":"290"}',
    );
    expect(plans[0].textContent).toContain('coach_plan_coach_hint{"count":15}');
    // Help to move: the import page, no public discount
    const help = container.querySelector('[data-migration-help] a');
    expect(help?.textContent).toBe('coach_migration_help');
    expect(help?.getAttribute('href')).toMatch(/^\/dashboard\/migration/);
    expect(container.textContent).not.toMatch(/MIGRATION|-50/);
  });

  it('asks for the terms, then sends the chosen offer to checkout', async () => {
    mocks.checkout.mockResolvedValue({ url: '#paid' });
    await render(<CoachOffer analyticsSource="athlete_limit" />);
    await click('[data-coach-subscribe]');
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(container.textContent).toContain('supporter_terms_required');

    await click('#coach-terms');
    await click(`[data-coach-plan="${Offer.COACH_PRO}"]`);
    await click('[data-coach-subscribe]');
    expect(mocks.checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        offer: Offer.COACH_PRO,
        interval: BillingInterval.YEAR,
        acceptTerms: true,
        source: 'athlete_limit',
      }),
    );
  });

  it('tells a Stripe subscriber the change is immediate and prorated', async () => {
    mocks.subscription = free({
      plan: 'COACH',
      provider: 'stripe',
      billingInterval: 'year',
      maxAthletes: 15,
    });
    await render(<CoachOffer analyticsSource="test" />);
    expect(container.textContent).toContain('coach_offer_change_note');
    expect(container.querySelector('[data-migration-help]')).toBeNull();
    // Their own plan is marked, and the next one up is chosen
    expect(
      container.querySelector(`[data-coach-plan="${Offer.COACH}"]`)
        ?.textContent,
    ).toContain('coach_offer_current');
    expect(
      container
        .querySelector(`[data-coach-plan="${Offer.COACH_PRO}"]`)
        ?.getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('tells a coach who paid during the trial that a change charges nothing yet', async () => {
    const trialEnd = new Date(Date.now() + 20 * 86_400_000).toISOString();
    mocks.subscription = free({
      plan: 'COACH',
      status: 'trialing',
      provider: 'stripe',
      billingInterval: 'year',
      currentPeriodEnd: trialEnd,
      maxAthletes: 15,
    });
    await render(<CoachOffer analyticsSource="test" />);
    expect(container.textContent).toContain('coach_offer_change_note_trial');
    expect(container.textContent).not.toContain('coach_offer_change_note"');
    expect(container.textContent).toContain('coach_terms_consent_trial');
    expect(container.textContent).not.toContain('supporter_terms_consent');
    expect(
      container.querySelector('[data-coach-no-charge]')?.textContent,
    ).toMatch(/^coach_offer_no_charge_until/);
  });

  it.each(['apple', 'google'])(
    'sells a Coach plan over a %s subscription that will not renew, and says what becomes of it',
    async (provider) => {
      mocks.checkout.mockResolvedValue({ url: '#paid' });
      mocks.subscription = free({
        plan: 'SUPPORTER',
        provider,
        billingInterval: 'year',
        cancelAtPeriodEnd: true,
        currentPeriodEnd: '2027-12-09T19:51:00.000Z',
        coaching: coaching({
          status: 'running',
          endsAt: new Date(Date.now() + 11 * 86_400_000),
        }),
      });
      await render(<CoachOffer analyticsSource="test" />);
      expect(
        container.querySelector('[data-coach-store-ending]')?.textContent,
      ).toMatch(/^coach_offer_store_ending_note.*2027/);
      // The running trial is kept: nothing charged before its end
      expect(
        container.querySelector('[data-coach-no-charge]')?.textContent,
      ).toMatch(/^coach_offer_no_charge_until/);
      await click('#coach-terms');
      await click('[data-coach-subscribe]');
      expect(mocks.checkout).toHaveBeenCalled();
    },
  );

  it('sells no lesser plan to someone whose store subscription gives unlimited athletes', async () => {
    mocks.subscription = free({
      plan: 'SUPPORTER',
      provider: 'apple',
      billingInterval: 'year',
      cancelAtPeriodEnd: true,
      currentPeriodEnd: '2027-12-09T19:51:00.000Z',
      coaching: coaching({}, { legacy: true }),
    });
    await render(<CoachOffer analyticsSource="test" />);
    expect(container.textContent).toContain('coach_legacy_note');
    expect(container.querySelector('[data-coach-subscribe]')).toBeNull();
  });

  it('sells nothing to someone a store bills, or before Stripe has the prices', async () => {
    mocks.subscription = free({
      plan: 'SUPPORTER',
      provider: 'apple',
      billingInterval: 'year',
    });
    await render(<CoachOffer analyticsSource="test" />);
    expect(container.textContent).toContain('coach_offer_store_note');
    expect(container.querySelector('[data-coach-subscribe]')).toBeNull();
    act(() => root.unmount());

    mocks.subscription = free({
      coaching: coaching({}, { plansAvailable: false }),
    });
    await render(<CoachOffer analyticsSource="test" />);
    expect(container.textContent).toContain('coach_offer_unavailable');
    expect(container.querySelector('[data-coach-subscribe]')).toBeNull();
  });
});

describe('FreeAthleteSlots', () => {
  const slots = () => container.querySelector('[data-free-athlete-slots]');

  it('counts the free places, and warns once the addresses go beyond them', async () => {
    mocks.subscription = free({ coaching: coaching({}, { athletes: 1 }) });
    const onSeePlans = vi.fn();
    await render(<FreeAthleteSlots adding={4} onSeePlans={onSeePlans} />);
    expect(slots()?.textContent).toBe('coach_free_counter{"count":1,"max":5}');
    act(() => root.unmount());

    await render(<FreeAthleteSlots adding={5} onSeePlans={onSeePlans} />);
    expect(slots()?.textContent).toContain('invite_free_slots_wait{"left":4}');
    const button = slots()!.querySelector('button')!;
    expect(button.textContent).toMatch(/^coach_free_counter_cta\{"days":30/);
    await act(async () => button.click());
    expect(onSeePlans).toHaveBeenCalledTimes(1);
  });

  it('never counts below zero for athletes kept beyond the limit', async () => {
    mocks.subscription = free({ coaching: coaching({}, { athletes: 7 }) });
    await render(<FreeAthleteSlots adding={1} />);
    expect(slots()?.textContent).toContain(
      'coach_free_counter{"count":5,"max":5}',
    );
    expect(slots()?.textContent).toContain('invite_free_slots_wait{"left":0}');
    // No way to the plans was given: no button
    expect(slots()!.querySelector('button')).toBeNull();
  });

  it('names no plan in the mobile apps', async () => {
    mocks.channel.mockReturnValue('app-store');
    await render(<FreeAthleteSlots adding={9} onSeePlans={vi.fn()} />);
    expect(slots()?.textContent).toContain('invite_free_slots_wait');
    expect(slots()!.querySelector('button')).toBeNull();
  });

  it('shows nothing once a plan lifts the limit, nor where nothing is sold', async () => {
    mocks.subscription = free({ maxAthletes: 15 });
    await render(<FreeAthleteSlots adding={9} />);
    expect(container.textContent).toBe('');
    act(() => root.unmount());

    mocks.subscription = free({ coaching: null, maxAthletes: null });
    await render(<FreeAthleteSlots adding={9} />);
    expect(container.textContent).toBe('');
  });
});

describe('CoachLimitNotice', () => {
  it('counts the free athletes from four, with what Coach costs after its free days', async () => {
    mocks.subscription = free({ coaching: coaching({}, { athletes: 3 }) });
    await render(<CoachLimitNotice />);
    expect(container.textContent).toBe('');
    act(() => root.unmount());

    mocks.subscription = free({ coaching: coaching({}, { athletes: 4 }) });
    await render(<CoachLimitNotice />);
    expect(container.textContent).toContain(
      'coach_free_counter{"count":4,"max":5}',
    );
    const link = container.querySelector('[data-coach-free-counter-cta]');
    expect(link?.textContent).toMatch(
      /^coach_free_counter_cta\{"days":30,"price":"supporter_price_month.+\}$/,
    );
    expect(link?.getAttribute('href')).toContain('coach_dashboard');
  });

  it('promises no free days to a Stripe subscriber, whose plan changes at once', async () => {
    mocks.subscription = free({
      plan: 'SUPPORTER',
      provider: 'stripe',
      coaching: coaching({}, { athletes: 4 }),
    });
    await render(<CoachLimitNotice />);
    expect(
      container.querySelector('[data-coach-free-counter-cta]')?.textContent,
    ).toBe('coach_trial_see_plans');
  });

  it('tells of athletes who wait for room, with the plans on the web only', async () => {
    mocks.subscription = free({
      coaching: coaching({}, { waitingAthletes: 2 }),
    });
    await render(<CoachLimitNotice />);
    const banner = () => container.querySelector('[data-coach-waiting-banner]');
    expect(banner()?.textContent).toContain(
      'coach_waiting_banner_many{"count":2}',
    );
    // Where to accept or refuse them, then what gives room
    expect(
      [...(banner()?.querySelectorAll('a') ?? [])].map((a) => a.textContent),
    ).toEqual(['coach_waiting_banner_requests', 'coach_trial_see_plans']);
    act(() => root.unmount());

    mocks.channel.mockReturnValue('app-store');
    mocks.subscription = free({
      coaching: coaching({}, { waitingAthletes: 1 }),
    });
    await render(<CoachLimitNotice />);
    expect(banner()?.textContent).toBe(
      'coach_waiting_banner_one' + 'coach_waiting_banner_requests',
    );
  });

  it('counts the real number of athletes kept after the trial, with the plans', async () => {
    mocks.subscription = free({
      coaching: coaching(
        { status: 'over', endsAt: new Date(Date.now() - 86_400_000) },
        { athletes: 12 },
      ),
    });
    await render(<CoachLimitNotice />);
    expect(container.textContent).toContain(
      'coach_free_counter_over{"count":12,"max":5}',
    );
    expect(container.textContent).not.toContain('5/5');
    expect(container.querySelector('a')?.textContent).toBe(
      'coach_trial_see_plans',
    );
  });

  it('says nothing to a coach whose plan covers them', async () => {
    mocks.subscription = free({ plan: 'COACH', maxAthletes: 15 });
    await render(<CoachLimitNotice />);
    expect(container.textContent).toBe('');
    act(() => root.unmount());
    mocks.subscription = free({ maxAthletes: null });
    await render(<CoachLimitNotice />);
    expect(container.textContent).toBe('');
  });

  it('announces the end of the trial in its last five days only', async () => {
    const endsIn = (days: number) =>
      free({
        maxAthletes: 15,
        coaching: coaching({
          status: 'running',
          endsAt: new Date(Date.now() + days * 86_400_000),
        }),
      });
    mocks.subscription = endsIn(12);
    await render(<CoachLimitNotice />);
    expect(container.querySelector('[data-coach-trial-banner]')).toBeNull();
    act(() => root.unmount());

    mocks.subscription = endsIn(4);
    await render(<CoachLimitNotice />);
    const banner = container.querySelector('[data-coach-trial-banner]');
    expect(banner?.textContent).toContain('coach_trial_banner');
    expect(banner?.textContent).toContain('coach_trial_see_plans');
    act(() => root.unmount());

    // The iOS app says when it ends, and points to no plan
    mocks.channel.mockReturnValue('app-store');
    await render(<CoachLimitNotice />);
    expect(container.textContent).toContain('coach_trial_banner');
    expect(container.textContent).not.toContain('coach_trial_see_plans');
  });

  it('announces the coach tools preview as it starts and as it ends', async () => {
    const endsIn = (days: number) =>
      free({
        coaching: coaching(
          {},
          {
            athletes: 1,
            previewEndsAt: new Date(Date.now() + days * 86_400_000),
          },
        ),
      });
    const banner = () =>
      container.querySelector('[data-coach-tools-preview-banner]');

    mocks.subscription = endsIn(29);
    await render(<CoachLimitNotice />);
    expect(banner()?.textContent).toContain(
      'coach_tools_preview_started_banner',
    );
    act(() => root.unmount());

    mocks.subscription = endsIn(15);
    await render(<CoachLimitNotice />);
    expect(banner()).toBeNull();
    act(() => root.unmount());

    mocks.subscription = endsIn(4);
    await render(<CoachLimitNotice />);
    expect(banner()?.textContent).toContain(
      'coach_tools_preview_ending_banner',
    );
    expect(banner()?.textContent).toContain('coach_trial_see_plans');
    act(() => root.unmount());

    // The mobile apps sell no coach plan: nothing about tools that lock
    mocks.channel.mockReturnValue('app-store');
    await render(<CoachLimitNotice />);
    expect(banner()).toBeNull();
  });
});

describe('CoachTrialDialog', () => {
  const started = (athletes = 6) =>
    free({
      maxAthletes: 15,
      coaching: coaching(
        { status: 'running', endsAt: new Date(), unseen: true },
        { athletes },
      ),
    });

  it('tells the coach once that the trial started, and records it', async () => {
    mocks.subscription = started();
    await render(<CoachTrialDialog />);
    const dialog = document.body.querySelector('[data-coach-trial-dialog]');
    expect(dialog?.textContent).toContain('coach_trial_modal_title{"count":6}');
    expect(dialog?.textContent).toContain(
      'coach_trial_modal_body{"free":5,"days":30}',
    );
    expect(dialog?.textContent).toContain('coach_migration_help');
    expect(dialog?.textContent).toContain('coach_trial_see_plans');
    expect(mocks.markSeen).toHaveBeenCalledTimes(1);
  });

  it('shows nothing when there is nothing to tell', async () => {
    await render(<CoachTrialDialog />);
    expect(document.body.querySelector('[data-coach-trial-dialog]')).toBeNull();
    expect(mocks.markSeen).not.toHaveBeenCalled();
  });

  it('waits while the year review is announced', async () => {
    mocks.subscription = started();
    mocks.announcement = 'showing';
    await render(<CoachTrialDialog />);
    expect(document.body.querySelector('[data-coach-trial-dialog]')).toBeNull();
    expect(mocks.markSeen).not.toHaveBeenCalled();
  });

  it('names no plan to buy in the mobile apps', async () => {
    mocks.channel.mockReturnValue('play-store');
    mocks.subscription = started(5);
    await render(<CoachTrialDialog />);
    const text =
      document.body.querySelector('[data-coach-trial-dialog]')?.textContent ??
      '';
    expect(text).toContain('coach_trial_modal_title_generic');
    expect(text).toContain('coach_trial_modal_body_plain');
    expect(text).not.toContain('coach_trial_see_plans');
    expect(text).not.toContain('coach_migration_help');
    expect(text).not.toContain('coach_offer_perk');
  });
});
