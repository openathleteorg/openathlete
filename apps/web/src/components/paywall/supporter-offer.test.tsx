// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Feature } from '@openathlete/shared';

import { SupporterOffer } from './supporter-offer';

const mocks = vi.hoisted(() => {
  class PurchaseCancelledError extends Error {}
  return {
    PurchaseCancelledError,
    channel: vi.fn<() => 'stripe' | 'app-store' | 'play-store' | null>(
      () => 'stripe',
    ),
    playPrices: vi.fn(),
    /** The store the purchase and restore hooks were asked for */
    hookStores: [] as string[],
    checkout: vi.fn(),
    purchase: vi.fn(),
    restore: vi.fn(),
    prices: vi.fn(),
    toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
    capture: vi.fn(),
    space: 'ATHLETE' as 'ATHLETE' | 'COACH',
    termsAtCheckout: false,
    onceAvailable: true,
  };
});

vi.mock('@/api/subscription', () => ({
  useCurrentSubscription: () => ({
    data: {
      termsAtCheckout: mocks.termsAtCheckout,
      oncePaymentAvailable: mocks.onceAvailable,
    },
  }),
  useCreateCheckout: () => ({ mutateAsync: mocks.checkout, isPending: false }),
  useStorePurchase: (store: string) => {
    mocks.hookStores.push(store);
    return { mutateAsync: mocks.purchase, isPending: false };
  },
  useRestoreStorePurchases: (store: string) => {
    mocks.hookStores.push(store);
    return { mutateAsync: mocks.restore, isPending: false };
  },
}));
vi.mock('@/contexts/space', () => ({
  useSpaceContext: () => ({ space: mocks.space }),
}));
vi.mock('@/utils/capacitor', () => ({
  purchaseChannel: mocks.channel,
  storeChannel: () => {
    const channel = mocks.channel();
    return channel === 'app-store' || channel === 'play-store' ? channel : null;
  },
}));
// The native layers; what chooses between them (utils/store) is the real one
vi.mock('@/utils/app-store', () => ({
  PurchaseCancelledError: mocks.PurchaseCancelledError,
  supporterPrices: mocks.prices,
  manageAppStoreSubscription: vi.fn(),
}));
vi.mock('@/utils/play-store', () => ({
  supporterPrices: mocks.playPrices,
  managePlayStoreSubscription: vi.fn(),
}));
vi.mock('@/utils/consent', () => ({
  privacyPolicyUrl: () => 'https://openathlete.org/privacy-policy',
}));
vi.mock('posthog-js/react', () => ({
  usePostHog: () => ({ capture: mocks.capture }),
}));
vi.mock('sonner', () => ({ toast: mocks.toast }));
vi.mock('@/paraglide/runtime', () => ({ getLocale: () => 'en' }));
vi.mock('@/paraglide/messages', () => ({
  m: {
    plan_supporter_name: () => 'Supporter',
    supporter_offer_also: () => 'Also with Supporter',
    supporter_offer_other_options: () => 'See the other options',
    supporter_offer_coach_note: () => 'Not for coaching',
    supporter_interval_label: () => 'Billing',
    supporter_interval_monthly: () => 'Monthly',
    supporter_interval_yearly: () => 'Yearly',
    supporter_interval_once: () => 'Once',
    supporter_once_hint: ({ months }: { months: number }) =>
      `${months} months of Supporter, no renewal`,
    supporter_price_once: ({ price }: { price: string }) => `€${price} once`,
    supporter_terms_consent_once: () => 'I accept the terms, for my perks',
    supporter_reassurance_once: () => 'Nothing renews',
    supporter_yearly_saving: () => '2 months free',
    supporter_price_month: ({ price }: { price: string }) => `€${price}/month`,
    supporter_price_year: ({ price }: { price: string }) => `€${price}/year`,
    supporter_tier_label: () => 'Your contribution',
    supporter_tier_note: () => 'Same perks at every amount',
    supporter_give_more: () => 'I want to give more',
    supporter_yearly_hint: ({ price }: { price: string }) =>
      `Billed ${price}, 2 months free`,
    supporter_price_billed: (p: { monthly: string; yearly: string }) =>
      `${p.monthly}, billed ${p.yearly}`,
    supporter_perk_lab: () => 'The Lab',
    supporter_offer_intro: () => 'Free to train with. A Supporter unlocks:',
    supporter_perk_ai: () => 'AI included',
    supporter_perk_more: () => 'And also themes',
    supporter_cta: () => 'Become a Supporter',
    supporter_cta_price: ({ price }: { price: string }) =>
      `Become a Supporter · ${price}`,
    supporter_terms_consent: () => 'I accept the terms of sale',
    supporter_terms_required: () => 'Tick the box to continue',
    supporter_terms_link: () => 'Read the terms of sale',
    supporter_terms_at_checkout: () => 'You will accept the terms when paying',
    supporter_reassurance: () => 'Secure payment',
    loading: () => 'Loading',
    subscription_checkout_error: () => 'Checkout failed',
    app_store_price_month: ({ price }: { price: string }) => `${price}/month`,
    app_store_price_year: ({ price }: { price: string }) => `${price}/year`,
    app_store_purchase_success: () => 'Thank you',
    app_store_purchase_error: () => 'Purchase failed',
    app_store_restore: () => 'Restore purchases',
    app_store_restore_success: () => 'Restored',
    app_store_restore_none: () => 'Nothing to restore',
    play_store_restore_none: () => 'Nothing on this Google account',
    play_store_products_unavailable: () => 'No prices on Google Play',
    play_store_subscription_terms: () => 'Renews through Google Play',
    app_store_restore_error: () => 'Restore failed',
    app_store_products_unavailable: () => 'No prices',
    app_store_retry: () => 'Try again',
    app_store_subscription_terms: () => 'Renews automatically',
    app_store_terms_of_use: () => 'Terms of use',
    app_store_privacy_policy: () => 'Privacy policy',
  },
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function render(feature?: Feature) {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  const queryClient = new QueryClient();
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <SupporterOffer analyticsSource="test" feature={feature} />
      </QueryClientProvider>,
    ),
  );
  // Let the App Store prices query resolve
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

afterEach(() => {
  mocks.space = 'ATHLETE';
  act(() => root.unmount());
  container.remove();
});

const button = (name: string) =>
  [...container.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(name),
  )!;

const radio = (group: string, name: string) =>
  [
    ...container.querySelectorAll(
      `[role="radiogroup"][aria-label="${group}"] [role="radio"]`,
    ),
  ].find((item) => item.textContent?.includes(name)) as HTMLButtonElement;

describe('SupporterOffer on the web (Stripe)', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.channel.mockReturnValue('stripe');
    mocks.checkout.mockResolvedValue({ url: '#checkout' });
    await render();
  });

  const acceptTerms = () =>
    act(() =>
      container.querySelector<HTMLButtonElement>('[role="checkbox"]')!.click(),
    );

  it('shows one offer: yearly picked, monthly, and no higher tier', () => {
    const yearly = radio('Billing', 'Yearly');
    expect(yearly.getAttribute('aria-checked')).toBe('true');
    // What it comes to each month, to compare with monthly, and what is billed
    expect(yearly.textContent).toContain('€4.17/month');
    expect(yearly.textContent).toContain('Billed €50/year, 2 months free');
    expect(radio('Billing', 'Monthly').textContent).toContain('€5/month');

    for (const price of ['€80/year', '€120/year', '€8/month', '€12/month']) {
      expect(container.textContent).not.toContain(price);
    }
    expect(
      container.querySelector(
        '[role="radiogroup"][aria-label="Your contribution"]',
      ),
    ).toBeNull();
  });

  it('says why Supporter exists on its own, and not in a feature’s paywall', async () => {
    expect(container.textContent).toContain('Free to train with.');
    act(() => root.unmount());
    container.remove();
    await render(Feature.LAB);
    // The paywall's own title said it: the list and the button only
    expect(container.textContent).not.toContain('Free to train with.');
    expect(container.querySelector('h3')).toBeNull();
    expect(container.querySelectorAll('li').length).toBeGreaterThan(0);
  });

  it('shows the yearly price and the button first in a feature’s paywall, the rest on request', async () => {
    act(() => root.unmount());
    container.remove();
    await render(Feature.THEMES);
    // The yearly and the monthly price, the rest on request
    expect(container.querySelectorAll('[role="radio"]')).toHaveLength(2);
    expect(radio('Billing', 'Yearly').getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(container.textContent).not.toContain('I want to give more');
    // The Lab's curves only where the Lab is what was asked for
    expect(container.querySelector('[data-lab-glimpse]')).toBeNull();
    // The other perks come after the button
    const cta = button('Become a Supporter');
    const perks = container.querySelector('li')!;
    expect(
      cta.compareDocumentPosition(perks) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(container.textContent).toContain('Also with Supporter');

    // Its own paywall does not list the Lab again
    act(() => root.unmount());
    container.remove();
    await render(Feature.LAB);
    const again = container.querySelectorAll('li');
    expect([...again].map((item) => item.textContent)).not.toContain('The Lab');
    expect(container.querySelector('[data-lab-glimpse]')).not.toBeNull();

    act(() => button('See the other options').click());
    expect(container.textContent).toContain('I want to give more');
    expect(document.activeElement).toBe(radio('Billing', 'Yearly'));
    act(() => radio('Billing', 'Monthly').click());
    expect(button('Become a Supporter').textContent).toBe(
      'Become a Supporter · €5/month',
    );
  });

  it('puts the Lab, with a glimpse of it, and the hosted AI first, and keeps coaching out', () => {
    const perks = [...container.querySelectorAll('li')].map(
      (item) => item.textContent,
    );
    expect(perks).toEqual(['The Lab', 'AI included', 'And also themes']);
    expect(
      container.querySelectorAll('[data-lab-glimpse][aria-hidden] svg'),
    ).toHaveLength(2);
  });

  it('names the price on the button, for the option picked', () => {
    expect(button('Become a Supporter').textContent).toBe(
      'Become a Supporter · €4.17/month, billed €50/year',
    );
    act(() => radio('Billing', 'Monthly').click());
    expect(button('Become a Supporter').textContent).toBe(
      'Become a Supporter · €5/month',
    );
  });

  it('shows the higher tiers on request, without suggesting one', () => {
    act(() => button('I want to give more').click());

    for (const price of ['€50/year', '€80/year', '€120/year']) {
      expect(radio('Your contribution', price)).toBeDefined();
    }
    expect(
      radio('Your contribution', '€50/year').getAttribute('aria-checked'),
    ).toBe('true');
    expect(container.textContent).not.toContain('Suggested');
    expect(button('I want to give more')).toBeUndefined();
  });

  it('keeps the tier when switching to monthly billing', () => {
    act(() => button('I want to give more').click());
    act(() => radio('Your contribution', '€80/year').click());
    act(() => radio('Billing', 'Monthly').click());

    expect(
      radio('Your contribution', '€8/month').getAttribute('aria-checked'),
    ).toBe('true');
    expect(button('Become a Supporter').textContent).toBe(
      'Become a Supporter · €8/month',
    );
  });

  it('keeps the button active and asks for the terms on a click without them', async () => {
    const cta = button('Become a Supporter');
    expect(cta.disabled).toBe(false);
    expect(container.querySelector('a[href$="/terms-of-sale"]')).not.toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();

    await act(async () => cta.click());

    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'Tick the box to continue',
    );
    const terms = container.querySelector('[role="checkbox"]')!;
    expect(terms.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(terms);

    acceptTerms();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await act(async () => button('Become a Supporter').click());
    expect(mocks.checkout).toHaveBeenCalledTimes(1);
  });

  it('reports each click on the button, with or without the terms', async () => {
    await act(async () => button('Become a Supporter').click());
    acceptTerms();
    await act(async () => button('Become a Supporter').click());

    const clicks = mocks.capture.mock.calls.filter(
      ([event]) => event === 'supporter_cta_clicked',
    );
    const click = {
      source: 'test',
      feature: null,
      option: 'year',
      amount_cents: 5000,
    };
    expect(clicks.map(([, properties]) => properties)).toEqual([
      { ...click, terms_accepted: false },
      { ...click, terms_accepted: true },
    ]);
    // The place the offer was shown travels to the payment
    expect(mocks.checkout).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'test' }),
    );
  });

  it('defaults to yearly billing at the lowest tier', async () => {
    acceptTerms();
    await act(async () => button('Become a Supporter').click());

    expect(mocks.checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        interval: 'year',
        amountCents: 5000,
        acceptTerms: true,
      }),
    );
  });

  it('offers a one-time payment: one amount, no renewal, its own words', async () => {
    const once = radio('Billing', 'Once');
    expect(once.textContent).toContain('€50 once');
    expect(once.textContent).toContain('12 months of Supporter, no renewal');
    // Yearly stays the option picked
    expect(once.getAttribute('aria-checked')).toBe('false');

    act(() => once.click());
    expect(button('I want to give more')).toBeUndefined();
    expect(container.textContent).toContain('I accept the terms, for my perks');
    expect(container.textContent).toContain('Nothing renews');
    expect(container.textContent).not.toContain('Secure payment');

    acceptTerms();
    await act(async () => button('Become a Supporter · €50 once').click());
    expect(mocks.checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        interval: 'once',
        amountCents: 5000,
        acceptTerms: true,
      }),
    );
  });

  it('goes back to the lowest yearly tier after a look at the one-time payment', () => {
    act(() => button('I want to give more').click());
    act(() => radio('Your contribution', '€80/year').click());
    act(() => radio('Billing', 'Once').click());
    act(() => radio('Billing', 'Yearly').click());

    expect(button('Become a Supporter').textContent).toContain(
      'billed €50/year',
    );
  });

  it('checks out the interval and tier the user picks', async () => {
    act(() => radio('Billing', 'Monthly').click());
    act(() => button('I want to give more').click());
    act(() => radio('Your contribution', '€12/month').click());
    acceptTerms();
    await act(async () => button('Become a Supporter').click());

    expect(mocks.checkout).toHaveBeenCalledWith(
      expect.objectContaining({ interval: 'month', amountCents: 1200 }),
    );
  });
});

describe('SupporterOffer before Stripe has the one-time price', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.channel.mockReturnValue('stripe');
    mocks.onceAvailable = false;
    await render();
  });

  afterEach(() => {
    mocks.onceAvailable = true;
  });

  it('offers the two subscriptions only', () => {
    expect(radio('Billing', 'Yearly')).toBeDefined();
    expect(radio('Billing', 'Monthly')).toBeDefined();
    expect(radio('Billing', 'Once')).toBeUndefined();
  });
});

describe('SupporterOffer when the payment page asks for the terms', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.channel.mockReturnValue('stripe');
    mocks.checkout.mockResolvedValue({ url: '#checkout' });
    mocks.termsAtCheckout = true;
    await render();
  });

  afterEach(() => {
    mocks.termsAtCheckout = false;
  });

  it('asks for no checkbox, says where the terms come and still links them', () => {
    expect(container.querySelector('[role="checkbox"]')).toBeNull();
    expect(container.textContent).toContain(
      'You will accept the terms when paying',
    );
    expect(container.querySelector('a[href$="/terms-of-sale"]')).not.toBeNull();
  });

  it('goes to the payment page on the first click, without claiming the terms', async () => {
    await act(async () => button('Become a Supporter').click());

    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(mocks.checkout).toHaveBeenCalledTimes(1);
    expect(mocks.checkout.mock.calls[0][0]).not.toHaveProperty('acceptTerms');
    expect(mocks.capture).toHaveBeenCalledWith(
      'supporter_cta_clicked',
      expect.objectContaining({ terms_accepted: null }),
    );
  });
});

describe('SupporterOffer and coaching', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.channel.mockReturnValue('stripe');
    await render();
  });

  // Coaching beyond the free limit is what the Coach plans sell
  it('promises nothing about athletes', () => {
    expect(container.textContent).not.toMatch(/athlete/i);
  });

  // Coaches bought Supporter to follow a sixth athlete
  it('tells a coach it lifts neither the athlete limit nor the coach tools', async () => {
    expect(container.querySelector('[data-supporter-coach-note]')).toBeNull();
    mocks.space = 'COACH';
    await render();
    expect(
      container.querySelector('[data-supporter-coach-note]'),
    ).not.toBeNull();
  });
});

const APP_STORE_PRICES = {
  'org.openathlete.supporter.monthly': '4,99 €',
  'org.openathlete.supporter.monthly.800': '7,99 €',
  'org.openathlete.supporter.monthly.1200': '11,99 €',
  'org.openathlete.supporter.yearly': '49,99 €',
  'org.openathlete.supporter.yearly.8000': '79,99 €',
  'org.openathlete.supporter.yearly.12000': '119,99 €',
};

describe('SupporterOffer in the iOS app (App Store)', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.channel.mockReturnValue('app-store');
    mocks.prices.mockResolvedValue(APP_STORE_PRICES);
    await render();
  });

  it("shows what App Review requires: Apple's prices, terms, links and restore", () => {
    // Yearly by default, at Apple's price; the higher tiers on request
    expect(radio('Billing', 'Yearly').textContent).toContain('49,99 €/year');
    expect(radio('Billing', 'Yearly').textContent).toContain('2 months free');
    expect(radio('Billing', 'Monthly').textContent).toContain('4,99 €/month');
    expect(container.textContent).not.toContain('79,99 €');
    expect(button('Become a Supporter').textContent).toBe(
      'Become a Supporter · 49,99 €/year',
    );
    act(() => button('I want to give more').click());
    for (const price of ['49,99 €', '79,99 €', '119,99 €']) {
      expect(radio('Your contribution', price)).toBeDefined();
    }
    expect(container.textContent).toContain('Renews automatically');
    expect(
      container.querySelector('a[href*="apple.com/legal"]')?.textContent,
    ).toBe('Terms of use');
    expect(
      container.querySelector('a[href$="/privacy-policy"]')?.textContent,
    ).toBe('Privacy policy');
    expect(button('Restore purchases')).toBeDefined();
  });

  it('sells subscriptions only: the one-time payment is not shown', () => {
    expect(radio('Billing', 'Yearly')).toBeDefined();
    expect(radio('Billing', 'Once')).toBeUndefined();
    expect(container.textContent).not.toContain('once');
  });

  it('neither sells through Stripe nor links to the web terms of sale', () => {
    expect(container.querySelector('[role="checkbox"]')).toBeNull();
    expect(container.querySelector('a[href$="/terms-of-sale"]')).toBeNull();
    expect(container.textContent).not.toContain('€5/month');
    // Never a price computed from our own table: Apple's only
    // No monthly equivalent either: the store's price is the one billed
    expect(container.textContent).not.toContain('billed');
    expect(container.textContent).not.toContain('Secure payment');
  });

  it('buys the interval and tier the user picks through the App Store', async () => {
    mocks.purchase.mockResolvedValue({});
    act(() => radio('Billing', 'Monthly').click());
    act(() => button('I want to give more').click());
    act(() => radio('Your contribution', '11,99 €').click());
    await act(async () => button('Become a Supporter').click());

    expect(mocks.purchase).toHaveBeenCalledWith({
      productId: 'org.openathlete.supporter.monthly.1200',
      feature: undefined,
      source: 'test',
    });
    expect(mocks.capture).toHaveBeenCalledWith('supporter_cta_clicked', {
      source: 'test',
      feature: null,
      option: 'month',
      amount_cents: 1200,
      store: 'app_store',
    });
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.toast.success).toHaveBeenCalledWith('Thank you');
  });

  it('stays quiet when the user closes the App Store sheet', async () => {
    mocks.purchase.mockRejectedValue(new mocks.PurchaseCancelledError());
    await act(async () => button('Become a Supporter').click());

    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it('reports a failed purchase', async () => {
    mocks.purchase.mockRejectedValue(new Error('network'));
    await act(async () => button('Become a Supporter').click());

    expect(mocks.toast.error).toHaveBeenCalledWith('Purchase failed');
  });

  it('says when there is nothing to restore', async () => {
    mocks.restore.mockResolvedValue(false);
    await act(async () => button('Restore purchases').click());

    expect(mocks.toast.info).toHaveBeenCalledWith('Nothing to restore');
  });
});

describe('SupporterOffer while new App Store tiers await review', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.channel.mockReturnValue('app-store');
    // StoreKit returns only the products already approved
    mocks.prices.mockResolvedValue({
      'org.openathlete.supporter.monthly': '4,99 €',
      'org.openathlete.supporter.yearly': '49,99 €',
    });
    await render();
  });

  it('offers the tiers on sale only, the one there is picked', async () => {
    expect(container.textContent).not.toContain('…');
    expect(container.textContent).not.toContain('No prices');
    expect(container.textContent).toContain('49,99 €/year');
    // One tier on sale: nothing more to give
    expect(button('I want to give more')).toBeUndefined();
    mocks.purchase.mockResolvedValue({});
    await act(async () => button('Become a Supporter').click());

    expect(mocks.purchase).toHaveBeenCalledWith(
      expect.objectContaining({
        productId: 'org.openathlete.supporter.yearly',
      }),
    );
  });
});

describe('SupporterOffer when the App Store returns no products', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.channel.mockReturnValue('app-store');
    mocks.prices.mockResolvedValue({});
    await render();
  });

  it('says so and lets the user try again, instead of waiting forever', async () => {
    expect(container.textContent).toContain('No prices');
    expect(button('Become a Supporter').disabled).toBe(true);

    mocks.prices.mockResolvedValue(APP_STORE_PRICES);
    await act(async () => button('Try again').click());
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(mocks.prices).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('49,99 €/year');
    expect(container.textContent).not.toContain('No prices');
  });
});

const PLAY_STORE_PRICES = {
  'month-500': '€4.99',
  'month-800': '€7.99',
  'month-1200': '€11.99',
  'year-5000': '€49.99',
  'year-8000': '€79.99',
  'year-12000': '€119.99',
};

describe('SupporterOffer in the Android app (Google Play)', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.hookStores.length = 0;
    mocks.channel.mockReturnValue('play-store');
    mocks.playPrices.mockResolvedValue(PLAY_STORE_PRICES);
    await render();
  });

  it("shows Google Play's prices by base plan, its terms, its links and restore", () => {
    expect(radio('Billing', 'Yearly').textContent).toContain('€49.99/year');
    expect(radio('Billing', 'Monthly').textContent).toContain('€4.99/month');
    expect(button('Become a Supporter').textContent).toBe(
      'Become a Supporter · €49.99/year',
    );
    act(() => button('I want to give more').click());
    for (const price of ['€49.99', '€79.99', '€119.99']) {
      expect(radio('Your contribution', price)).toBeDefined();
    }
    expect(container.textContent).toContain('Renews through Google Play');
    expect(container.textContent).not.toContain('Renews automatically');
    expect(
      container.querySelector('a[href*="play.google.com/about/play-terms"]')
        ?.textContent,
    ).toBe('Terms of use');
    expect(container.querySelector('a[href*="apple.com"]')).toBeNull();
    expect(
      container.querySelector('a[href$="/privacy-policy"]')?.textContent,
    ).toBe('Privacy policy');
    expect(button('Restore purchases')).toBeDefined();
    // Bought and restored through Google Play, never the App Store
    expect(new Set(mocks.hookStores)).toEqual(new Set(['play-store']));
    expect(mocks.prices).not.toHaveBeenCalled();
  });

  it('sells the two subscriptions only, and points to no payment elsewhere', () => {
    expect(radio('Billing', 'Once')).toBeUndefined();
    expect(container.textContent).not.toContain('once');
    expect(container.querySelector('[role="checkbox"]')).toBeNull();
    expect(container.querySelector('a[href$="/terms-of-sale"]')).toBeNull();
    // Never a price of our own table: Google Play's only
    expect(container.textContent).not.toContain('€5/month');
    // No monthly equivalent either: the store's price is the one billed
    expect(container.textContent).not.toContain('billed');
    expect(container.textContent).not.toContain('Secure payment');
  });

  it('buys the base plan of the interval and tier the user picks', async () => {
    mocks.purchase.mockResolvedValue(undefined);
    act(() => radio('Billing', 'Monthly').click());
    act(() => button('I want to give more').click());
    act(() => radio('Your contribution', '€11.99').click());
    await act(async () => button('Become a Supporter').click());

    expect(mocks.purchase).toHaveBeenCalledWith({
      productId: 'month-1200',
      feature: undefined,
      source: 'test',
    });
    expect(mocks.capture).toHaveBeenCalledWith('supporter_cta_clicked', {
      source: 'test',
      feature: null,
      option: 'month',
      amount_cents: 1200,
      store: 'play_store',
    });
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.toast.success).toHaveBeenCalledWith('Thank you');
  });

  it('stays quiet when the user closes the Google Play sheet', async () => {
    mocks.purchase.mockRejectedValue(new mocks.PurchaseCancelledError());
    await act(async () => button('Become a Supporter').click());

    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it('says in its own words when the Google account has nothing to restore', async () => {
    mocks.restore.mockResolvedValue(false);
    await act(async () => button('Restore purchases').click());

    expect(mocks.toast.info).toHaveBeenCalledWith(
      'Nothing on this Google account',
    );
  });

  it('shows only the base plans Google Play sells in this country', async () => {
    act(() => root.unmount());
    container.remove();
    mocks.playPrices.mockResolvedValue({
      'month-500': '€4.99',
      'year-5000': '€49.99',
    });
    await render();

    // One tier: nothing more to give, no picker
    expect(button('I want to give more')).toBeUndefined();
    expect(radio('Billing', 'Yearly').textContent).toContain('€49.99/year');
  });
});

describe('SupporterOffer when Google Play returns no products', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.channel.mockReturnValue('play-store');
    mocks.playPrices.mockResolvedValue({});
    await render();
  });

  it('says so in the words of Google Play, and sells nothing meanwhile', () => {
    expect(container.textContent).toContain('No prices on Google Play');
    expect(button('Become a Supporter').disabled).toBe(true);
  });
});
