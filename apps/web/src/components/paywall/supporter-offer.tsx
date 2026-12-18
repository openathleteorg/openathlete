import {
  useCreateCheckout,
  useCurrentSubscription,
  useRestoreStorePurchases,
  useStorePurchase,
} from '@/api/subscription';
import { useSpaceContext } from '@/contexts/space';
import { m } from '@/paraglide/messages';
import {
  AnalyticsEvent,
  analyticsErrorCodeFromUnknown,
} from '@/utils/analytics-events';
import { PurchaseCancelledError } from '@/utils/app-store';
import { type StoreChannel, storeChannel } from '@/utils/capacitor';
import { privacyPolicyUrl } from '@/utils/consent';
import { cn } from '@/utils/shadcn';
import {
  STORE_EVENT_NAME,
  STORE_TERMS_URL,
  storePrices,
  storeProductId,
} from '@/utils/store';
import {
  defaultSupporterTier,
  sameTierIn,
  supporterIntervalName,
  supporterPriceLabel,
  supporterTiers,
  supporterYearlyPerMonthLabel,
  termsOfSaleUrl,
} from '@/utils/supporter';
import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';

import {
  BillingInterval,
  Feature,
  ONCE_PAYMENT_MONTHS,
  SubscriptionPlan,
} from '@openathlete/shared';

import { LabSampleChart } from '../statistics/lab-sample-chart';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { SparklesIcon } from '../ui/sparkles-icon';

type OfferProps = {
  /** Where the offer was shown (PostHog) */
  analyticsSource: string;
  /** The locked feature whose paywall shows the offer */
  feature?: Feature;
  className?: string;
};

/**
 * The Supporter subscription: what it adds to the free plan, yearly or
 * monthly at one price, sold through Stripe on the web and through the
 * store in the mobile apps (App Store, Google Play). The higher tiers give
 * the same and show on request. Builds that sell nothing never show it.
 */
export function SupporterOffer(props: OfferProps) {
  const store = storeChannel();
  return store ? (
    <StoreSupporterOffer store={store} {...props} />
  ) : (
    <StripeSupporterOffer {...props} />
  );
}

function OfferHeader() {
  return (
    <div className="flex items-center gap-2">
      <SparklesIcon className="size-5 text-primary" />
      <h3 className="text-lg font-semibold">{m.plan_supporter_name()}</h3>
    </div>
  );
}

interface OfferOption {
  interval: BillingInterval;
  price: string;
  /** Under the name: what the option saves */
  hint?: string;
}

/** The ways to pay, one card each, the yearly one first */
function OptionCards({
  value,
  onChange,
  options,
  collapsed = false,
  onExpand,
}: {
  value: BillingInterval;
  onChange: (interval: BillingInterval) => void;
  options: OfferOption[];
  /** Shows the first two options, and a link to the rest */
  collapsed?: boolean;
  onExpand?: () => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  // Collapsed: the yearly and the monthly price, the rest on request
  const shown = collapsed ? options.slice(0, 2) : options;
  return (
    <div>
      <div
        ref={group}
        role="radiogroup"
        aria-label={m.supporter_interval_label()}
        className="grid gap-2"
      >
        {shown.map((option) => {
          const checked = value === option.interval;
          return (
            <button
              key={option.interval}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => onChange(option.interval)}
              className={cn(
                'flex min-h-14 items-center gap-3 rounded-md border px-3 py-2 text-left text-sm transition-colors',
                checked ? 'border-primary bg-primary/5' : 'hover:bg-muted',
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'flex size-4 shrink-0 items-center justify-center rounded-full border',
                  checked ? 'border-primary' : 'border-input',
                )}
              >
                {checked && <span className="size-2 rounded-full bg-primary" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">
                  {supporterIntervalName(option.interval)}
                </span>
                {option.hint && (
                  <span className="block text-xs text-muted-foreground">
                    {option.hint}
                  </span>
                )}
              </span>
              <span className="shrink-0 font-medium tabular-nums">
                {option.price}
              </span>
            </button>
          );
        })}
      </div>
      {collapsed && (
        <button
          type="button"
          onClick={() => {
            onExpand?.();
            // The link goes away: the focus stays on the choice made
            group.current
              ?.querySelector<HTMLElement>('[aria-checked="true"]')
              ?.focus();
          }}
          className="inline-flex min-h-11 items-center text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          {m.supporter_offer_other_options()}
        </button>
      )}
    </div>
  );
}

/**
 * The tier: a bigger contribution for the same perks. Nobody is steered to
 * a higher one: the offer shows them on request only.
 */
export function TierPicker({
  tiers,
  value,
  onChange,
  label,
}: {
  tiers: readonly number[];
  value: number;
  onChange: (amountCents: number) => void;
  label: (amountCents: number) => string;
}) {
  return (
    <div className="space-y-2">
      <div
        role="radiogroup"
        aria-label={m.supporter_tier_label()}
        className="grid grid-cols-3 gap-2"
      >
        {tiers.map((tier) => (
          <button
            key={tier}
            type="button"
            role="radio"
            aria-checked={value === tier}
            onClick={() => onChange(tier)}
            className={cn(
              'flex min-h-11 flex-col items-center justify-center rounded-md border px-2 py-2 text-center text-sm font-medium transition-colors',
              value === tier ? 'border-primary bg-primary/5' : 'hover:bg-muted',
            )}
          >
            {label(tier)}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{m.supporter_tier_note()}</p>
    </div>
  );
}

/** The higher tiers, behind a quiet link */
function GiveMore({
  open,
  onOpen,
  children,
}: {
  open: boolean;
  onOpen: () => void;
  children: React.ReactNode;
}) {
  if (open) return <>{children}</>;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="inline-flex min-h-11 items-center text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
    >
      {m.supporter_give_more()}
    </button>
  );
}

/** Made-up curves, as in the Lab's own locked preview */
function LabGlimpse() {
  return (
    <div
      aria-hidden
      data-lab-glimpse
      className="grid grid-cols-2 gap-2 select-none"
    >
      {([0, 1] as const).map((variant) => (
        <div key={variant} className="rounded-md border px-2 [&>svg]:h-16">
          <LabSampleChart variant={variant} />
        </div>
      ))}
    </div>
  );
}

/** The features whose paywall shows the Lab's curves */
const LAB_FEATURES: Feature[] = [Feature.LAB, Feature.STATISTICS_COMPARE];

/**
 * Why Supporter exists, then what it unlocks: the Lab, the one perk that
 * sells, with a glimpse of its charts, and the hosted AI; the rest after.
 * A feature's paywall has said why already, in its own title: the list only.
 */
function SupporterPerks({
  intro = true,
  after = false,
  withoutLab = false,
}: {
  intro?: boolean;
  /** Under the button of a feature's paywall: what else comes with it */
  after?: boolean;
  /** The paywall is the Lab's own: its title said it */
  withoutLab?: boolean;
}) {
  const { space } = useSpaceContext();
  const perks = [
    ...(withoutLab ? [] : [m.supporter_perk_lab()]),
    m.supporter_perk_ai(),
    m.supporter_perk_more(),
  ];
  return (
    <div className="space-y-3">
      {intro && (
        <p className="text-sm text-pretty text-muted-foreground">
          {m.supporter_offer_intro()}
        </p>
      )}
      {after ? (
        <p className="text-xs font-medium text-muted-foreground">
          {m.supporter_offer_also()}
        </p>
      ) : (
        <LabGlimpse />
      )}
      <ul className="space-y-2">
        {perks.map((perk) => (
          <li key={perk} className="flex items-start gap-2 text-sm">
            <Check className="mt-0.5 size-4 shrink-0 text-green-600" />
            <span>{perk}</span>
          </li>
        ))}
      </ul>
      {/* Coaches bought Supporter to follow a sixth athlete: it does not */}
      {space === 'COACH' && (
        <p
          data-supporter-coach-note
          className="text-xs text-pretty text-muted-foreground"
        >
          {m.supporter_offer_coach_note()}
        </p>
      )}
    </div>
  );
}

function StripeSupporterOffer({
  analyticsSource,
  feature,
  className,
}: OfferProps) {
  const posthog = usePostHog();
  const createCheckout = useCreateCheckout();
  const { data: subscription } = useCurrentSubscription();
  // The Stripe payment page asks for the terms itself: no checkbox here
  const termsAtCheckout = Boolean(subscription?.termsAtCheckout);
  // Offered once Stripe has its price, which the API says
  const onceAvailable = Boolean(subscription?.oncePaymentAvailable);
  const [interval, setInterval] = useState(BillingInterval.YEAR);
  const [amountCents, setAmountCents] = useState(() =>
    defaultSupporterTier(BillingInterval.YEAR),
  );
  const [showTiers, setShowTiers] = useState(false);
  // A feature's paywall shows the yearly price and the button first: the
  // other ways to pay open on request
  const [showOptions, setShowOptions] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [termsMissing, setTermsMissing] = useState(false);
  const termsRef = useRef<HTMLButtonElement>(null);
  const changeInterval = (next: BillingInterval) => {
    setAmountCents(sameTierIn(amountCents, interval, next));
    setInterval(next);
  };
  const tierIn = (option: BillingInterval) =>
    sameTierIn(amountCents, interval, option);
  // A single payment for a fixed time: one amount, and nothing to cancel
  const once = interval === BillingInterval.ONCE;
  // Yearly reads as its monthly cost, next to the monthly price; what is
  // billed is always said with it
  const yearly = supporterYearlyPerMonthLabel(tierIn(BillingInterval.YEAR));
  const yearlyPrice = m.supporter_price_billed({
    monthly: yearly.perMonth,
    yearly: yearly.billed,
  });

  const subscribe = async () => {
    posthog?.capture(AnalyticsEvent.supporter_cta_clicked, {
      source: analyticsSource,
      feature: feature ?? null,
      option: interval,
      amount_cents: amountCents,
      terms_accepted: termsAtCheckout ? null : acceptTerms,
    });
    // The button always answers: it says what is missing instead of
    // staying grey
    if (!termsAtCheckout && !acceptTerms) {
      setTermsMissing(true);
      termsRef.current?.focus();
      return;
    }
    const settingsUrl = `${window.location.origin}/dashboard/settings?tab=subscription`;
    try {
      const { url } = await createCheckout.mutateAsync({
        interval,
        amountCents,
        ...(!termsAtCheckout && { acceptTerms: true as const }),
        successUrl: `${settingsUrl}&success=true`,
        cancelUrl: `${settingsUrl}&canceled=true`,
        feature,
        source: analyticsSource,
      });
      posthog?.capture('subscription_upgrade_initiated', {
        plan: SubscriptionPlan.SUPPORTER,
        interval,
        amount_cents: amountCents,
        source: analyticsSource,
        feature: feature ?? null,
      });
      window.location.href = url;
    } catch (error) {
      posthog?.capture(AnalyticsEvent.subscription_checkout_failed, {
        plan: SubscriptionPlan.SUPPORTER,
        interval,
        source: analyticsSource,
        feature: feature ?? null,
        error_code: analyticsErrorCodeFromUnknown(error),
      });
      toast.error(m.subscription_checkout_error());
    }
  };

  return (
    <div
      data-supporter-offer
      className={cn('space-y-5 rounded-lg border p-5', className)}
    >
      {!feature && <OfferHeader />}
      {!feature && <SupporterPerks />}
      {feature && LAB_FEATURES.includes(feature) && <LabGlimpse />}
      <div className="space-y-2">
        <OptionCards
          value={interval}
          onChange={changeInterval}
          collapsed={Boolean(feature) && !showOptions}
          onExpand={() => setShowOptions(true)}
          options={[
            {
              interval: BillingInterval.YEAR,
              price: yearly.perMonth,
              hint: m.supporter_yearly_hint({ price: yearly.billed }),
            },
            {
              interval: BillingInterval.MONTH,
              price: supporterPriceLabel(
                BillingInterval.MONTH,
                tierIn(BillingInterval.MONTH),
              ),
            },
            ...(onceAvailable
              ? [
                  {
                    interval: BillingInterval.ONCE,
                    price: supporterPriceLabel(
                      BillingInterval.ONCE,
                      defaultSupporterTier(BillingInterval.ONCE),
                    ),
                    hint: m.supporter_once_hint({
                      months: ONCE_PAYMENT_MONTHS,
                    }),
                  },
                ]
              : []),
          ]}
        />
        {!once && (!feature || showOptions) && (
          <GiveMore open={showTiers} onOpen={() => setShowTiers(true)}>
            <TierPicker
              tiers={supporterTiers(interval)}
              value={amountCents}
              onChange={setAmountCents}
              label={(tier) => supporterPriceLabel(interval, tier)}
            />
          </GiveMore>
        )}
      </div>

      <div className="space-y-3">
        {!termsAtCheckout && (
          <>
            <div className="flex items-start gap-3">
              <Checkbox
                ref={termsRef}
                id="supporter-terms"
                className="mt-0.5"
                checked={acceptTerms}
                aria-invalid={termsMissing}
                aria-describedby={
                  termsMissing ? 'supporter-terms-missing' : undefined
                }
                onCheckedChange={(checked) => {
                  setAcceptTerms(checked === true);
                  if (checked === true) setTermsMissing(false);
                }}
              />
              <Label
                htmlFor="supporter-terms"
                className="text-xs leading-relaxed font-normal text-muted-foreground"
              >
                {once
                  ? m.supporter_terms_consent_once()
                  : m.supporter_terms_consent()}
              </Label>
            </div>
            {termsMissing && (
              <p
                id="supporter-terms-missing"
                role="alert"
                className="text-xs text-destructive"
              >
                {m.supporter_terms_required()}
              </p>
            )}
            <a
              href={termsOfSaleUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="block text-xs underline underline-offset-4"
            >
              {m.supporter_terms_link()}
            </a>
          </>
        )}
        {/* The yearly label is long: it wraps on a phone, never widens it */}
        <Button
          className="h-auto min-h-11 w-full whitespace-normal"
          onClick={subscribe}
          disabled={createCheckout.isPending}
        >
          {createCheckout.isPending
            ? m.loading()
            : m.supporter_cta_price({
                price:
                  interval === BillingInterval.YEAR
                    ? yearlyPrice
                    : supporterPriceLabel(interval, amountCents),
              })}
        </Button>
        {termsAtCheckout && (
          <p className="text-center text-xs text-pretty text-muted-foreground">
            {m.supporter_terms_at_checkout()}{' '}
            <a
              href={termsOfSaleUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4"
            >
              {m.supporter_terms_link()}
            </a>
          </p>
        )}
        <p className="text-center text-xs text-pretty text-muted-foreground">
          {once ? m.supporter_reassurance_once() : m.supporter_reassurance()}
        </p>
      </div>
      {feature && (
        <SupporterPerks
          intro={false}
          after
          withoutLab={LAB_FEATURES.includes(feature)}
        />
      )}
    </div>
  );
}

/**
 * In a mobile app the store sells: its own localized prices, never those of
 * the offers table, the auto-renewal terms in its words, links to its terms
 * of use and to the privacy policy, and a way to restore purchases (App
 * Store guideline 3.1.2; Google Play asks the same). It sells the two
 * subscriptions only, and nothing here points to a payment elsewhere.
 */
function StoreSupporterOffer({
  store,
  analyticsSource,
  feature,
  className,
}: OfferProps & { store: StoreChannel }) {
  const posthog = usePostHog();
  const purchase = useStorePurchase(store);
  const restore = useRestoreStorePurchases(store);
  const storeName = STORE_EVENT_NAME[store];
  const onPlay = store === 'play-store';
  const [interval, setInterval] = useState(BillingInterval.YEAR);
  const [chosen, setAmountCents] = useState(() =>
    defaultSupporterTier(BillingInterval.YEAR),
  );
  const [showTiers, setShowTiers] = useState(false);
  const prices = useQuery({
    queryKey: [store, 'supporter-prices'],
    queryFn: () => storePrices(store),
    staleTime: Infinity,
  });
  const privacyUrl = privacyPolicyUrl();
  const storePrice = (option: BillingInterval, tier: number) => {
    const id = storeProductId(store, option, tier);
    return id ? prices.data?.[id] : undefined;
  };
  // Only the tiers the store sells for this storefront: a product waiting
  // for review, or not active in this country, is not returned
  const tiers = supporterTiers(interval).filter(
    (tier) =>
      storeProductId(store, interval, tier) !== null &&
      (!prices.isSuccess || storePrice(interval, tier) !== undefined),
  );
  const amountCents = tiers.includes(chosen) ? chosen : (tiers[0] ?? chosen);
  const productId = storeProductId(store, interval, amountCents);

  const changeInterval = (next: BillingInterval) => {
    setAmountCents(sameTierIn(amountCents, interval, next));
    setInterval(next);
  };
  const priceLabel = (option: BillingInterval, tier: number) => {
    const price = storePrice(option, tier);
    if (!price) return '…';
    return option === BillingInterval.YEAR
      ? m.app_store_price_year({ price })
      : m.app_store_price_month({ price });
  };

  const subscribe = async () => {
    if (!productId) return;
    posthog?.capture(AnalyticsEvent.supporter_cta_clicked, {
      source: analyticsSource,
      feature: feature ?? null,
      option: interval,
      amount_cents: amountCents,
      store: storeName,
    });
    posthog?.capture('subscription_upgrade_initiated', {
      plan: SubscriptionPlan.SUPPORTER,
      interval,
      amount_cents: amountCents,
      source: analyticsSource,
      feature: feature ?? null,
      store: storeName,
    });
    try {
      await purchase.mutateAsync({
        productId,
        feature,
        source: analyticsSource,
      });
      toast.success(m.app_store_purchase_success());
    } catch (error) {
      if (error instanceof PurchaseCancelledError) return;
      posthog?.capture(AnalyticsEvent.subscription_checkout_failed, {
        plan: SubscriptionPlan.SUPPORTER,
        interval,
        source: analyticsSource,
        feature: feature ?? null,
        store: storeName,
        error_code: analyticsErrorCodeFromUnknown(error),
      });
      toast.error(m.app_store_purchase_error());
    }
  };

  const restorePurchases = async () => {
    try {
      const restored = await restore.mutateAsync();
      if (restored) toast.success(m.app_store_restore_success());
      else {
        toast.info(
          onPlay ? m.play_store_restore_none() : m.app_store_restore_none(),
        );
      }
    } catch {
      toast.error(m.app_store_restore_error());
    }
  };

  return (
    <div
      data-supporter-offer
      className={cn('space-y-5 rounded-lg border p-5', className)}
    >
      {!feature && <OfferHeader />}
      {!feature && <SupporterPerks />}
      {feature && LAB_FEATURES.includes(feature) && <LabGlimpse />}
      <div className="space-y-2">
        <OptionCards
          value={interval}
          onChange={changeInterval}
          options={[
            {
              interval: BillingInterval.YEAR,
              price: priceLabel(
                BillingInterval.YEAR,
                sameTierIn(amountCents, interval, BillingInterval.YEAR),
              ),
              hint: m.supporter_yearly_saving(),
            },
            {
              interval: BillingInterval.MONTH,
              price: priceLabel(
                BillingInterval.MONTH,
                sameTierIn(amountCents, interval, BillingInterval.MONTH),
              ),
            },
          ]}
        />
        {tiers.length > 1 && (
          <GiveMore open={showTiers} onOpen={() => setShowTiers(true)}>
            <TierPicker
              tiers={tiers}
              value={amountCents}
              onChange={setAmountCents}
              label={(tier) => storePrice(interval, tier) ?? '…'}
            />
          </GiveMore>
        )}
      </div>

      <div className="space-y-3">
        <Button
          className="h-11 w-full"
          onClick={subscribe}
          disabled={purchase.isPending || !storePrice(interval, amountCents)}
        >
          {purchase.isPending
            ? m.loading()
            : storePrice(interval, amountCents)
              ? m.supporter_cta_price({
                  price: priceLabel(interval, amountCents),
                })
              : m.supporter_cta()}
        </Button>
        {/* The store answers without products when they are not set up for
            this storefront: say so instead of showing "…" forever */}
        {(prices.isError ||
          (prices.isSuccess && !storePrice(interval, amountCents))) && (
          <div className="flex flex-col items-center gap-2 text-center">
            <p className="text-xs text-destructive">
              {onPlay
                ? m.play_store_products_unavailable()
                : m.app_store_products_unavailable()}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => prices.refetch()}
              disabled={prices.isFetching}
            >
              {m.app_store_retry()}
            </Button>
          </div>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">
          {onPlay
            ? m.play_store_subscription_terms()
            : m.app_store_subscription_terms()}
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <a
            href={STORE_TERMS_URL[store]}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4"
          >
            {m.app_store_terms_of_use()}
          </a>
          {privacyUrl && (
            <a
              href={privacyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4"
            >
              {m.app_store_privacy_policy()}
            </a>
          )}
        </div>
        <Button
          variant="ghost"
          className="h-11 w-full"
          onClick={restorePurchases}
          disabled={restore.isPending}
        >
          {restore.isPending ? m.loading() : m.app_store_restore()}
        </Button>
      </div>
      {feature && (
        <SupporterPerks
          intro={false}
          after
          withoutLab={LAB_FEATURES.includes(feature)}
        />
      )}
    </div>
  );
}
