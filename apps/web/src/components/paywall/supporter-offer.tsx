import {
  useAppStorePurchase,
  useCreateCheckout,
  useCurrentSubscription,
  useRestoreAppStorePurchases,
} from '@/api/subscription';
import { m } from '@/paraglide/messages';
import {
  AnalyticsEvent,
  analyticsErrorCodeFromUnknown,
} from '@/utils/analytics-events';
import { PurchaseCancelledError, supporterPrices } from '@/utils/app-store';
import { purchaseChannel } from '@/utils/capacitor';
import { privacyPolicyUrl } from '@/utils/consent';
import { cn } from '@/utils/shadcn';
import {
  defaultSupporterTier,
  sameTierIn,
  supporterIntervalName,
  supporterPriceLabel,
  supporterTiers,
  termsOfSaleUrl,
} from '@/utils/supporter';
import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';

import {
  BillingInterval,
  FREE_PLAN_MAX_ATHLETES,
  Feature,
  ONCE_PAYMENT_MONTHS,
  SubscriptionPlan,
  appleProductFor,
} from '@openathlete/shared';

import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { SparklesIcon } from '../ui/sparkles-icon';

/** Apple's standard licence agreement, the terms of App Store purchases */
const APPLE_STANDARD_EULA =
  'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

type OfferProps = {
  /** Where the offer was shown (PostHog) */
  analyticsSource: string;
  /** The locked feature whose paywall shows the offer */
  feature?: Feature;
  /**
   * Shown to someone who coaches: until the Coach offer is on sale,
   * Supporter lifts the athlete limit and opens the coach tools
   */
  coach?: boolean;
  className?: string;
};

/**
 * The Supporter subscription: what it adds to the free plan, yearly or
 * monthly at one price, sold through Stripe on the web and the App Store in
 * the iOS app. The higher tiers give the same and show on request. Builds
 * that sell nothing (the Android app) never show it.
 */
export function SupporterOffer(props: OfferProps) {
  return purchaseChannel() === 'app-store' ? (
    <AppStoreSupporterOffer {...props} />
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
}: {
  value: BillingInterval;
  onChange: (interval: BillingInterval) => void;
  options: OfferOption[];
}) {
  return (
    <div
      role="radiogroup"
      aria-label={m.supporter_interval_label()}
      className="grid gap-2"
    >
      {options.map((option) => {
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

/** Why Supporter exists, then what it unlocks: the hosted AI first */
function SupporterPerks({ coach }: { coach?: boolean }) {
  const perks = [
    m.supporter_perk_ai(),
    ...(coach
      ? [m.supporter_perk_coach({ count: FREE_PLAN_MAX_ATHLETES })]
      : []),
    m.supporter_perk_more(),
  ];
  return (
    <div className="space-y-3">
      <p className="text-sm text-pretty text-muted-foreground">
        {m.supporter_offer_intro()}
      </p>
      <ul className="space-y-2">
        {perks.map((perk) => (
          <li key={perk} className="flex items-start gap-2 text-sm">
            <Check className="mt-0.5 size-4 shrink-0 text-green-600" />
            <span>{perk}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StripeSupporterOffer({
  analyticsSource,
  feature,
  coach,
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
    <div className={cn('space-y-5 rounded-lg border p-5', className)}>
      <OfferHeader />
      <SupporterPerks coach={coach} />
      <div className="space-y-2">
        <OptionCards
          value={interval}
          onChange={changeInterval}
          options={[
            {
              interval: BillingInterval.YEAR,
              price: supporterPriceLabel(
                BillingInterval.YEAR,
                tierIn(BillingInterval.YEAR),
              ),
              hint: m.supporter_yearly_hint({
                cents: Math.round(tierIn(BillingInterval.YEAR) / 365),
              }),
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
        {!once && (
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
        <Button
          className="h-11 w-full"
          onClick={subscribe}
          disabled={createCheckout.isPending}
        >
          {createCheckout.isPending
            ? m.loading()
            : m.supporter_cta_price({
                price: supporterPriceLabel(interval, amountCents),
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
    </div>
  );
}

/**
 * In the iOS app, App Review requires the App Store's own localized prices,
 * the auto-renewal terms, links to the terms of use and the privacy policy,
 * and a way to restore purchases (guideline 3.1.2).
 */
function AppStoreSupporterOffer({
  analyticsSource,
  feature,
  coach,
  className,
}: OfferProps) {
  const posthog = usePostHog();
  const purchase = useAppStorePurchase();
  const restore = useRestoreAppStorePurchases();
  const [interval, setInterval] = useState(BillingInterval.YEAR);
  const [chosen, setAmountCents] = useState(() =>
    defaultSupporterTier(BillingInterval.YEAR),
  );
  const [showTiers, setShowTiers] = useState(false);
  const prices = useQuery({
    queryKey: ['app-store', 'supporter-prices'],
    queryFn: supporterPrices,
    staleTime: Infinity,
  });
  const privacyUrl = privacyPolicyUrl();
  const storePrice = (option: BillingInterval, tier: number) => {
    const id = appleProductFor(option, tier)?.productId;
    return id ? prices.data?.[id] : undefined;
  };
  // Only the tiers the App Store sells for this storefront: a product
  // waiting for App Review is not returned yet
  const tiers = supporterTiers(interval).filter(
    (tier) =>
      appleProductFor(interval, tier) !== null &&
      (!prices.isSuccess || storePrice(interval, tier) !== undefined),
  );
  const amountCents = tiers.includes(chosen) ? chosen : (tiers[0] ?? chosen);
  const productId = appleProductFor(interval, amountCents)?.productId;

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
      store: 'app_store',
    });
    posthog?.capture('subscription_upgrade_initiated', {
      plan: SubscriptionPlan.SUPPORTER,
      interval,
      amount_cents: amountCents,
      source: analyticsSource,
      feature: feature ?? null,
      store: 'app_store',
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
        store: 'app_store',
        error_code: analyticsErrorCodeFromUnknown(error),
      });
      toast.error(m.app_store_purchase_error());
    }
  };

  const restorePurchases = async () => {
    try {
      const restored = await restore.mutateAsync();
      if (restored) toast.success(m.app_store_restore_success());
      else toast.info(m.app_store_restore_none());
    } catch {
      toast.error(m.app_store_restore_error());
    }
  };

  return (
    <div className={cn('space-y-5 rounded-lg border p-5', className)}>
      <OfferHeader />
      <SupporterPerks coach={coach} />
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
        {/* StoreKit answers without products when they are not set up for
            this storefront: say so instead of showing "…" forever */}
        {(prices.isError ||
          (prices.isSuccess && !storePrice(interval, amountCents))) && (
          <div className="flex flex-col items-center gap-2 text-center">
            <p className="text-xs text-destructive">
              {m.app_store_products_unavailable()}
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
          {m.app_store_subscription_terms()}
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <a
            href={APPLE_STANDARD_EULA}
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
    </div>
  );
}
