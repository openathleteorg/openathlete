// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ClubLimitPanel } from './club-capacity';
import { ClubPlanBuy, ClubPlanPanel } from './club-plan';

const mocks = vi.hoisted(() => ({
  channel: vi.fn<() => 'stripe' | 'app-store' | 'play-store' | null>(
    () => 'stripe',
  ),
  subscription: { termsAtCheckout: false } as Record<string, unknown>,
  checkout: vi.fn(),
  portal: vi.fn(),
  cancel: vi.fn(),
  resume: vi.fn(),
  change: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock('@/api/subscription', () => ({
  useCurrentSubscription: () => ({ data: mocks.subscription }),
}));
vi.mock('@/api/club', () => ({
  useClubPlanCheckoutMutation: () => ({
    mutateAsync: mocks.checkout,
    isPending: false,
  }),
  useClubPlanPortalMutation: () => ({
    mutateAsync: mocks.portal,
    isPending: false,
  }),
  useCancelClubPlanMutation: () => ({ mutate: mocks.cancel, isPending: false }),
  useResumeClubPlanMutation: () => ({ mutate: mocks.resume, isPending: false }),
  useChangeOrganisationMutation: () => ({
    mutateAsync: mocks.change,
    isPending: false,
  }),
  ClubAPI: {},
}));
vi.mock('@/utils/capacitor', () => ({ purchaseChannel: mocks.channel }));
vi.mock('@/utils/supporter', () => ({
  termsOfSaleUrl: () => 'https://site.test/terms',
  supporterPriceLabel: (_: string, cents: number) =>
    `supporter_price_year{"price":"${cents / 100}"}`,
}));
vi.mock('sonner', () => ({ toast: mocks.toast }));
// Radix's select needs pointer events jsdom lacks: a native one instead
vi.mock('@/components/ui/select', () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (value: string) => void;
    children: React.ReactNode;
  }) => (
    <select
      data-select
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
    >
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  SelectItem: ({
    value,
    children,
  }: {
    value: string;
    children: React.ReactNode;
  }) => <option value={value}>{children}</option>,
}));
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

async function render(node: React.ReactNode, url = '/club') {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(<MemoryRouter initialEntries={[url]}>{node}</MemoryRouter>),
  );
}

const click = (selector: string) =>
  act(async () => {
    container.querySelector<HTMLElement>(selector)?.click();
  });

/** Picks an option of the nth select: the tier, then the billing */
const choose = (index: number, value: string) =>
  act(async () => {
    const select = container.querySelectorAll('select')[index];
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
const buyButton = () =>
  container.querySelector<HTMLButtonElement>('[data-organisation-buy]')!;

const FREE = {
  plan: 'free' as const,
  athletes: 12,
  maxAthletes: 30,
  staff: 2,
  maxStaff: 3,
};
const CLUB = {
  ...FREE,
  plan: 'club' as const,
  maxAthletes: 150,
  maxStaff: null,
};
const billing = (over: object = {}) => ({
  purchasable: true,
  online: false,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  pastDue: false,
  organisationPurchasable: false,
  commitmentEndsAt: null as Date | null,
  flexibleFrom: null as Date | null,
  organisationBilling: null as 'monthly' | 'yearly' | 'flexible' | null,
  currency: null as 'eur' | 'usd' | null,
  ...over,
});
const RENEWS = new Date('2027-11-27T12:00:00Z');
const ORGANISATION = {
  ...CLUB,
  plan: 'organisation' as const,
  athletes: 150,
  maxAthletes: 150,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.channel.mockReturnValue('stripe');
  mocks.subscription = { termsAtCheckout: false };
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('ClubPlanBuy', () => {
  it('asks for the terms, then leaves for the payment page of the club', async () => {
    mocks.checkout.mockResolvedValue({ url: '#stripe' });
    await render(
      <ClubPlanBuy clubId={7} clubName="Lakeside" billing={billing()} />,
    );
    const button = container.querySelector('[data-club-upgrade]');
    expect(button?.textContent).toBe(
      'club_plan_cta{"price":"supporter_price_year{\\"price\\":\\"150\\"}"}',
    );

    // The button always answers: it says what is missing
    await click('[data-club-upgrade]');
    expect(container.querySelector('[role=alert]')?.textContent).toBe(
      'supporter_terms_required',
    );
    expect(mocks.checkout).not.toHaveBeenCalled();

    await click('#club-plan-terms');
    await click('[data-club-upgrade]');
    expect(mocks.checkout).toHaveBeenCalledTimes(1);
    const [sent] = mocks.checkout.mock.calls[0];
    expect(sent.acceptTerms).toBe(true);
    expect(sent.successUrl).toMatch(/tab=clubs&club=7&club_plan=success$/);
    expect(sent.cancelUrl).toMatch(/tab=clubs&club=7$/);
  });

  it('shows no checkbox when the payment page asks for the terms', async () => {
    mocks.subscription = { termsAtCheckout: true };
    mocks.checkout.mockResolvedValue({ url: '#stripe' });
    await render(
      <ClubPlanBuy clubId={7} clubName="Lakeside" billing={billing()} />,
    );
    expect(container.querySelector('#club-plan-terms')).toBeNull();
    await click('[data-club-upgrade]');
    expect(mocks.checkout.mock.calls[0][0]).not.toHaveProperty('acceptTerms');
  });

  it('keeps the bank transfer for the clubs that cannot pay online', async () => {
    await render(
      <ClubPlanBuy clubId={7} clubName="Lakeside" billing={billing()} />,
    );
    expect(
      container
        .querySelector('[data-club-plan-transfer]')
        ?.getAttribute('href'),
    ).toMatch(/^mailto:contact@openathlete\.org\?subject=/);
  });

  it('is a mail until Stripe has the price of the plan', async () => {
    await render(
      <ClubPlanBuy
        clubId={7}
        clubName="Lakeside"
        billing={billing({ purchasable: false })}
      />,
    );
    const link = container.querySelector('[data-club-upgrade]');
    expect(link?.getAttribute('href')).toMatch(/^mailto:/);
    expect(container.querySelector('#club-plan-terms')).toBeNull();
  });

  it('says so when the payment page cannot be opened', async () => {
    mocks.subscription = { termsAtCheckout: true };
    mocks.checkout.mockRejectedValue(new Error('503'));
    await render(
      <ClubPlanBuy clubId={7} clubName="Lakeside" billing={billing()} />,
    );
    await click('[data-club-upgrade]');
    expect(mocks.toast.error).toHaveBeenCalledWith(
      'subscription_checkout_error',
    );
  });
});

describe('ClubPlanPanel', () => {
  const panel = (
    capacity: typeof FREE | typeof CLUB | typeof ORGANISATION,
    state: object,
  ) => (
    <ClubPlanPanel
      clubId={7}
      clubName="Lakeside"
      capacity={capacity}
      billing={billing(state)}
    />
  );

  it('says what the free plan takes and offers the Club plan', async () => {
    await render(panel(FREE, {}));
    const text = container.textContent ?? '';
    expect(text).toContain('club_plan_free{"athletes":30,"staff":3}');
    expect(text).toContain(
      'club_limit_offer{"clubAthletes":150,"price":"€150"}',
    );
    expect(container.querySelector('[data-club-upgrade]')).not.toBeNull();
  });

  it('shows the renewal of a plan paid online, its invoices and how to stop it', async () => {
    await render(panel(CLUB, { online: true, currentPeriodEnd: RENEWS }));
    expect(container.textContent).toContain(
      'club_plan_renews{"date":"November 27, 2027"}',
    );
    expect(container.querySelector('[data-club-upgrade]')).toBeNull();

    mocks.portal.mockResolvedValue({ url: '#portal' });
    await click('[data-club-plan-manage]');
    expect(mocks.portal).toHaveBeenCalledTimes(1);

    // Stopping asks first
    await click('[data-club-plan-cancel]');
    expect(mocks.cancel).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(
      'club_plan_cancel_confirm{"date":"November 27, 2027"}',
    );
  });

  it('opens the confirmation from the link of the renewal notice', async () => {
    await render(
      panel(CLUB, { online: true, currentPeriodEnd: RENEWS }),
      '/club?cancel=1',
    );
    expect(document.body.textContent).toContain('club_plan_cancel_confirm');
  });

  it('lets a plan set to end be resumed, and offers nothing to cancel', async () => {
    await render(
      panel(CLUB, {
        online: true,
        currentPeriodEnd: RENEWS,
        cancelAtPeriodEnd: true,
      }),
      '/club?cancel=1',
    );
    expect(container.textContent).toContain('club_plan_ends');
    expect(container.querySelector('[data-club-plan-cancel]')).toBeNull();
    expect(document.body.textContent).not.toContain('club_plan_cancel_confirm');
    await click('[data-club-plan-resume]');
    expect(mocks.resume).toHaveBeenCalledTimes(1);
  });

  it('warns of a failed payment, with the way to fix it', async () => {
    await render(
      panel(FREE, { online: true, currentPeriodEnd: RENEWS, pastDue: true }),
    );
    expect(container.querySelector('[role=alert]')?.textContent).toBe(
      'club_plan_past_due',
    );
    expect(container.querySelector('[data-club-plan-manage]')).not.toBeNull();
    // Not sold a second time while Stripe still runs the first
    expect(container.querySelector('[data-club-upgrade]')).toBeNull();
  });

  it('shows a plan paid by bank transfer with nothing to manage', async () => {
    await render(panel(CLUB, { currentPeriodEnd: RENEWS }));
    expect(container.textContent).toContain('club_plan_granted');
    expect(container.querySelector('[data-club-plan-manage]')).toBeNull();
    expect(container.querySelector('[data-club-plan-cancel]')).toBeNull();
  });

  it('thanks the owner once back from the payment, and waits until Stripe confirms', async () => {
    await render(panel(FREE, {}), '/club?club_plan=success');
    expect(container.textContent).toContain('club_plan_pending');
    expect(container.querySelector('[data-club-upgrade]')).toBeNull();
    expect(mocks.toast.success).not.toHaveBeenCalled();
    act(() => root.unmount());
    container.remove();

    await render(
      panel(CLUB, { online: true, currentPeriodEnd: RENEWS }),
      '/club?club_plan=success',
    );
    expect(mocks.toast.success).toHaveBeenCalledTimes(1);
    expect(mocks.toast.success).toHaveBeenCalledWith(
      'club_plan_success{"club":"Lakeside"}',
    );
  });
});

describe('ClubLimitPanel', () => {
  const FULL = { ...FREE, athletes: 30 };
  const limit = () => (
    <ClubLimitPanel
      clubId={7}
      clubName="Lakeside"
      capacity={FULL}
      billing={billing()}
    />
  );

  it('offers the Club plan to a full club on the web', async () => {
    await render(limit());
    expect(container.textContent).toContain('club_closed_owner');
    expect(container.querySelector('[data-club-plan-buy]')).not.toBeNull();
  });

  it.each(['app-store', 'play-store'] as const)(
    'says the limit and nothing else in the %s app',
    async (channel) => {
      mocks.channel.mockReturnValue(channel);
      await render(limit());
      expect(container.textContent).toBe(
        'club_closed_owner{"athletes":30,"staff":3}',
      );
      expect(container.querySelector('a')).toBeNull();
      expect(container.querySelector('button')).toBeNull();
    },
  );
});

describe('Organisation', () => {
  it('sells a tier that takes the club, priced before VAT, through Stripe', async () => {
    mocks.checkout.mockResolvedValue({ url: '#stripe' });
    await render(
      <ClubPlanPanel
        clubId={7}
        clubName="Lakeside"
        capacity={FREE}
        billing={billing({ organisationPurchasable: true })}
      />,
    );
    expect(
      container.querySelector('[data-organisation-price]')?.textContent,
    ).toBe('organisation_price_month{"price":"€150"}');
    await click('#organisation-terms');
    await click('[data-organisation-buy]');
    expect(mocks.checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        acceptTerms: true,
        organisation: { maxAthletes: 150, billing: 'monthly', currency: 'eur' },
      }),
    );
  });

  it('moves a Club plan paid online to Organisation without a new payment page', async () => {
    mocks.change.mockResolvedValue({});
    await render(
      <ClubPlanPanel
        clubId={7}
        clubName="Lakeside"
        capacity={CLUB}
        billing={billing({
          online: true,
          currentPeriodEnd: RENEWS,
          organisationPurchasable: true,
        })}
      />,
    );
    // Sold to organisations: no consumer's right of withdrawal to recall
    expect(
      container.querySelector('label[for="organisation-terms"]')?.textContent,
    ).toBe('organisation_terms_consent');
    await click('#organisation-terms');
    await click('[data-organisation-buy]');
    expect(mocks.change).toHaveBeenCalledWith({
      acceptTerms: true,
      maxAthletes: 150,
      billing: 'monthly',
    });
    expect(mocks.checkout).not.toHaveBeenCalled();
  });

  it('says until when a monthly Organisation is committed, and stops it then', async () => {
    const COMMITTED = new Date('2027-06-15T12:00:00Z');
    await render(
      <ClubPlanPanel
        clubId={7}
        clubName="Lakeside"
        capacity={ORGANISATION}
        billing={billing({
          online: true,
          currentPeriodEnd: RENEWS,
          commitmentEndsAt: COMMITTED,
          organisationPurchasable: true,
        })}
      />,
    );
    expect(container.textContent).toContain(
      'organisation_current{"athletes":150}',
    );
    expect(container.textContent).toContain(
      'organisation_commitment{"date":"June 15, 2027"}',
    );
    await click('[data-club-plan-cancel]');
    expect(document.body.textContent).toContain(
      'organisation_cancel_confirm{"date":"June 15, 2027"}',
    );
  });

  it('says when a committed Organisation moves to flexible billing', async () => {
    const COMMITTED = new Date('2027-06-15T12:00:00Z');
    await render(
      <ClubPlanPanel
        clubId={7}
        clubName="Lakeside"
        capacity={ORGANISATION}
        billing={billing({
          online: true,
          currentPeriodEnd: RENEWS,
          commitmentEndsAt: COMMITTED,
          flexibleFrom: COMMITTED,
        })}
      />,
    );
    expect(container.textContent).toContain(
      'organisation_flexible_from{"date":"June 15, 2027"}',
    );
  });

  it('names no commitment apart from the renewal of a yearly Organisation', async () => {
    await render(
      <ClubPlanPanel
        clubId={7}
        clubName="Lakeside"
        capacity={ORGANISATION}
        billing={billing({
          online: true,
          currentPeriodEnd: RENEWS,
          commitmentEndsAt: RENEWS,
        })}
      />,
    );
    expect(container.textContent).toContain('organisation_renews');
    expect(container.textContent).not.toContain('organisation_commitment');
    expect(container.textContent).not.toContain('organisation_flexible_from');
  });

  it('offers the next tier to a full Organisation, and keeps everyone', async () => {
    mocks.change.mockResolvedValue({});
    await render(
      <ClubLimitPanel
        clubId={7}
        clubName="Lakeside"
        capacity={ORGANISATION}
        billing={billing({ online: true, organisationPurchasable: true })}
      />,
    );
    expect(container.textContent).toContain(
      'organisation_full{"athletes":150,"next":300}',
    );
    await click('#organisation-terms');
    await click('[data-organisation-buy]');
    expect(mocks.change).toHaveBeenCalledWith(
      expect.objectContaining({ maxAthletes: 300 }),
    );
  });

  it('changes only the billing of a tier, and nothing as it is', async () => {
    mocks.change.mockResolvedValue({});
    const plan = billing({
      online: true,
      currentPeriodEnd: RENEWS,
      organisationPurchasable: true,
      organisationBilling: 'monthly',
      currency: 'usd',
    });
    await render(
      <ClubPlanPanel
        clubId={7}
        clubName="Lakeside"
        capacity={ORGANISATION}
        billing={plan}
      />,
    );
    // Its own tier (not the next one) and billing: nothing to submit
    expect(buyButton().disabled).toBe(true);
    expect(
      container.querySelector('[data-organisation-price]')?.textContent,
    ).toBe('organisation_price_month{"price":"$175"}');

    await choose(1, 'yearly');
    expect(buyButton().disabled).toBe(false);
    expect(
      container.querySelector('[data-organisation-price]')?.textContent,
    ).toBe('organisation_price_year{"price":"$2,100"}');
    await click('#organisation-terms');
    await click('[data-organisation-buy]');
    expect(mocks.change).toHaveBeenCalledWith({
      acceptTerms: true,
      maxAthletes: 150,
      billing: 'yearly',
    });
  });

  it('dates a move to flexible billing, and takes back one asked for', async () => {
    mocks.change.mockResolvedValue({});
    const COMMITTED = new Date(Date.now() + 90 * 24 * 3600 * 1000);
    const date = COMMITTED.toLocaleDateString('en', { dateStyle: 'long' });
    const plan = {
      online: true,
      currentPeriodEnd: RENEWS,
      organisationPurchasable: true,
      organisationBilling: 'monthly' as const,
      currency: 'eur' as const,
      commitmentEndsAt: COMMITTED,
    };
    await render(
      <ClubPlanPanel
        clubId={7}
        clubName="Lakeside"
        capacity={{ ...ORGANISATION, maxAthletes: 1000 }}
        billing={billing(plan)}
      />,
    );
    await choose(1, 'flexible');
    expect(
      container.querySelector('[data-organisation-price]')?.textContent,
    ).toBe(
      `organisation_price_from{"price":"organisation_price_month{\\"price\\":\\"€990\\"}","date":"${date}"}`,
    );
    root.unmount();
    container.remove();

    // Already asked: the committed billing again takes it back
    await render(
      <ClubPlanPanel
        clubId={7}
        clubName="Lakeside"
        capacity={{ ...ORGANISATION, maxAthletes: 1000 }}
        billing={billing({ ...plan, flexibleFrom: COMMITTED })}
      />,
    );
    expect(buyButton().disabled).toBe(true);
    await choose(1, 'monthly');
    await click('#organisation-terms');
    await click('[data-organisation-buy]');
    expect(mocks.change).toHaveBeenCalledWith({
      acceptTerms: true,
      maxAthletes: 1000,
      billing: 'monthly',
    });
  });

  it('asks for a quote beyond the last tier', async () => {
    await render(
      <ClubLimitPanel
        clubId={7}
        clubName="Lakeside"
        capacity={{ ...ORGANISATION, athletes: 1000, maxAthletes: 1000 }}
        billing={billing({ online: true, organisationPurchasable: true })}
      />,
    );
    expect(container.textContent).toContain(
      'organisation_full_quote{"athletes":1000}',
    );
    expect(container.querySelector('[data-organisation-buy]')).toBeNull();
    expect(
      container
        .querySelector('[data-organisation-quote]')
        ?.getAttribute('href'),
    ).toMatch(/^mailto:contact@openathlete\.org/);
  });
});
