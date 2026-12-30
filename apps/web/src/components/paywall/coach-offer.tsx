import { useCreateCheckout, useCurrentSubscription } from '@/api/subscription';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import {
  AnalyticsEvent,
  analyticsErrorCodeFromUnknown,
} from '@/utils/analytics-events';
import {
  COACH_OFFERS,
  COACH_PLAN_ATHLETES,
  CoachOfferKey,
  coachPlanCents,
  coachPlanName,
  coachPlanOf,
  coachPlanPriceLabel,
} from '@/utils/coach-plans';
import { cn } from '@/utils/shadcn';
import {
  isActiveSupporter,
  supporterIntervalName,
  termsOfSaleUrl,
} from '@/utils/supporter';
import { Check, Users } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';

import {
  BillingInterval,
  BillingProvider,
  COACH_TRIAL_DAYS,
  FREE_PLAN_MAX_ATHLETES,
  Feature,
  Offer,
  SubscriptionStatus,
} from '@openathlete/shared';

import { MigrationHelp } from '../coach/migration-help';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';

interface CoachOfferProps {
  /** Where the offer was shown (PostHog) */
  analyticsSource: string;
  /** The locked coach tool whose paywall shows the offer */
  feature?: Feature;
  /** The plan chosen at first; the one above the user's own otherwise */
  initial?: CoachOfferKey;
  /** Under a section that already carries the title */
  untitled?: boolean;
  className?: string;
  /** Closes the dialog showing the offer when a link leaves it */
  onNavigate?: () => void;
}

const INTERVALS = [BillingInterval.YEAR, BillingInterval.MONTH] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/** How far the trial's end must be for Stripe to wait for it (48 h, rounded up) */
const TRIAL_KEPT_FROM_MS = 49 * 60 * 60 * 1000;

/**
 * The Coach and Coach Pro plans, sold on the web only: the mobile apps
 * never render this (their stores do not sell these plans, and nothing in
 * them may point to a payment elsewhere).
 */
export function CoachOffer({
  analyticsSource,
  feature,
  initial,
  untitled = false,
  className,
  onNavigate,
}: CoachOfferProps) {
  const posthog = usePostHog();
  const createCheckout = useCreateCheckout();
  const { data: subscription } = useCurrentSubscription();
  const current = coachPlanOf(subscription);
  const termsAtCheckout = Boolean(subscription?.termsAtCheckout);
  const [offer, setOffer] = useState<CoachOfferKey>(
    initial ?? (current === Offer.COACH ? Offer.COACH_PRO : Offer.COACH),
  );
  const [interval, setInterval] = useState<BillingInterval>(
    subscription?.billingInterval === BillingInterval.MONTH
      ? BillingInterval.MONTH
      : BillingInterval.YEAR,
  );
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [termsMissing, setTermsMissing] = useState(false);
  const termsRef = useRef<HTMLButtonElement>(null);

  // Someone who already pays through Stripe changes plan at once, prorated
  const subscribed = Boolean(subscription && isActiveSupporter(subscription));
  const changing =
    subscribed && subscription?.provider === BillingProvider.STRIPE;
  const once = subscription?.billingInterval === BillingInterval.ONCE;
  // A store's subscription cannot be moved from here, nor a one-time support.
  // One that will not renew leaves the way to a Coach plan, except where an
  // earlier subscription gives more than the plan would (coach_legacy_note)
  const legacy = Boolean(subscription?.coaching?.legacy);
  const storeEndsAt =
    subscribed &&
    !legacy &&
    (subscription?.provider === BillingProvider.APPLE ||
      subscription?.provider === BillingProvider.GOOGLE) &&
    subscription.cancelAtPeriodEnd &&
    subscription.currentPeriodEnd
      ? new Date(subscription.currentPeriodEnd)
      : null;
  const blocked = subscribed && !storeEndsAt && (!changing || once);
  const isCurrent =
    current === offer && subscription?.billingInterval === interval;
  // Bought during the trial, the plan is charged only when the trial ends
  // (the server asks Stripe to wait when it can, more than two days ahead)
  const trialEndsAt = subscription?.coaching?.trial.endsAt;
  // A plan already paid during the trial and changed: Stripe keeps the
  // trial, so the new plan is not charged before it ends either
  const paidTrialEnd =
    changing &&
    subscription?.status === SubscriptionStatus.TRIALING &&
    subscription.currentPeriodEnd &&
    new Date(subscription.currentPeriodEnd).getTime() > Date.now()
      ? new Date(subscription.currentPeriodEnd)
      : null;
  // A first Coach plan asks for the card and charges nothing for 30 days,
  // once per account (the server decides: coachPlanChargedFrom)
  const [freeDaysEnd] = useState(
    () => new Date(Date.now() + COACH_TRIAL_DAYS * DAY_MS),
  );
  const freeDays =
    !changing && subscription?.coaching?.trial.status === 'available';
  const chargedFrom =
    paidTrialEnd ??
    (freeDays
      ? freeDaysEnd
      : !changing &&
          subscription?.coaching?.trial.status === 'running' &&
          trialEndsAt &&
          new Date(trialEndsAt).getTime() - Date.now() > TRIAL_KEPT_FROM_MS
        ? new Date(trialEndsAt)
        : null);

  const subscribe = async () => {
    posthog?.capture(AnalyticsEvent.coach_cta_clicked, {
      source: analyticsSource,
      feature: feature ?? null,
      offer,
      option: interval,
      amount_cents: coachPlanCents(offer, interval),
      terms_accepted: termsAtCheckout ? null : acceptTerms,
    });
    // The button always answers: it says what is missing
    if (!termsAtCheckout && !acceptTerms) {
      setTermsMissing(true);
      termsRef.current?.focus();
      return;
    }
    const settingsUrl = `${window.location.origin}/dashboard/settings?tab=subscription`;
    try {
      const { url } = await createCheckout.mutateAsync({
        offer,
        interval,
        ...(!termsAtCheckout && { acceptTerms: true as const }),
        successUrl: `${settingsUrl}&success=true`,
        cancelUrl: `${settingsUrl}&canceled=true`,
        feature,
        source: analyticsSource,
      });
      posthog?.capture('subscription_upgrade_initiated', {
        plan: offer,
        interval,
        amount_cents: coachPlanCents(offer, interval),
        source: analyticsSource,
        feature: feature ?? null,
      });
      window.location.href = url;
    } catch (error) {
      posthog?.capture(AnalyticsEvent.subscription_checkout_failed, {
        plan: offer,
        interval,
        source: analyticsSource,
        feature: feature ?? null,
        error_code: analyticsErrorCodeFromUnknown(error),
      });
      toast.error(m.subscription_checkout_error());
    }
  };

  // What a year costs less than twelve months, in whole months
  const monthsFree = Math.floor(
    12 -
      coachPlanCents(offer, BillingInterval.YEAR) /
        coachPlanCents(offer, BillingInterval.MONTH),
  );
  const perks = [
    m.coach_offer_perk_athletes({ coach: COACH_PLAN_ATHLETES }),
    m.coach_offer_perk_tools(),
    m.coach_offer_perk_messages(),
    m.coach_offer_perk_supporter(),
    m.coach_offer_perk_free_athletes({ free: FREE_PLAN_MAX_ATHLETES }),
  ];

  return (
    <div
      className={cn('space-y-5 rounded-lg border p-5', className)}
      data-coach-offer
    >
      {!untitled && (
        <div className="flex items-center gap-2">
          <Users className="size-5 text-primary" />
          <h3 className="text-lg font-semibold">{m.coach_plans_title()}</h3>
        </div>
      )}
      <ul className="space-y-2">
        {perks.map((perk) => (
          <li key={perk} className="flex items-start gap-2 text-sm">
            <Check className="mt-0.5 size-4 shrink-0 text-green-600" />
            <span>{perk}</span>
          </li>
        ))}
      </ul>

      {!subscription?.coaching?.plansAvailable ? (
        <p className="text-sm text-muted-foreground">
          {m.coach_offer_unavailable()}
        </p>
      ) : blocked ? (
        <p className="text-sm text-pretty text-muted-foreground">
          {once && subscription?.currentPeriodEnd
            ? m.coach_offer_once_note({
                date: new Date(
                  subscription.currentPeriodEnd,
                ).toLocaleDateString(getLocale(), { dateStyle: 'long' }),
              })
            : legacy
              ? m.coach_legacy_note()
              : m.coach_offer_store_note()}
        </p>
      ) : (
        <>
          {storeEndsAt && (
            <p
              className="rounded-md bg-muted p-3 text-sm text-pretty"
              data-coach-store-ending
            >
              {m.coach_offer_store_ending_note({
                date: storeEndsAt.toLocaleDateString(getLocale(), {
                  dateStyle: 'long',
                }),
              })}
            </p>
          )}
          <div
            role="radiogroup"
            aria-label={m.supporter_interval_label()}
            className="grid grid-cols-2 gap-2"
          >
            {INTERVALS.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={interval === option}
                onClick={() => setInterval(option)}
                className={cn(
                  'min-h-11 rounded-md border px-3 py-2 text-sm font-medium transition-colors',
                  interval === option
                    ? 'border-primary bg-primary/5'
                    : 'hover:bg-muted',
                )}
              >
                {supporterIntervalName(option)}
                {option === BillingInterval.YEAR && monthsFree > 0 && (
                  <span className="block text-xs font-normal text-primary">
                    {m.coach_offer_yearly_saving({ months: monthsFree })}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div
            role="radiogroup"
            aria-label={m.coach_offer_plan_label()}
            className="grid gap-2"
          >
            {COACH_OFFERS.map((option) => {
              const checked = offer === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  data-coach-plan={option}
                  onClick={() => setOffer(option)}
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
                    {checked && (
                      <span className="size-2 rounded-full bg-primary" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">
                      {coachPlanName(option)}
                      {current === option && (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          {m.coach_offer_current()}
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {option === Offer.COACH
                        ? m.coach_plan_coach_hint({
                            count: COACH_PLAN_ATHLETES,
                          })
                        : m.coach_plan_pro_hint()}
                    </span>
                  </span>
                  <span className="shrink-0 font-medium tabular-nums">
                    {coachPlanPriceLabel(option, interval)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="space-y-3">
            {!termsAtCheckout && (
              <>
                <div className="flex items-start gap-3">
                  <Checkbox
                    ref={termsRef}
                    id="coach-terms"
                    className="mt-0.5"
                    checked={acceptTerms}
                    aria-invalid={termsMissing}
                    aria-describedby={
                      termsMissing ? 'coach-terms-missing' : undefined
                    }
                    onCheckedChange={(checked) => {
                      setAcceptTerms(checked === true);
                      if (checked === true) setTermsMissing(false);
                    }}
                  />
                  <Label
                    htmlFor="coach-terms"
                    className="text-xs leading-relaxed font-normal text-muted-foreground"
                  >
                    {chargedFrom
                      ? m.coach_terms_consent_trial({
                          date: chargedFrom.toLocaleDateString(getLocale(), {
                            dateStyle: 'long',
                          }),
                        })
                      : m.supporter_terms_consent()}
                  </Label>
                </div>
                {termsMissing && (
                  <p
                    id="coach-terms-missing"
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
              disabled={createCheckout.isPending || isCurrent}
              data-coach-subscribe
            >
              {createCheckout.isPending
                ? m.loading()
                : freeDays
                  ? m.coach_offer_cta_free_days({
                      plan: coachPlanName(offer),
                      days: COACH_TRIAL_DAYS,
                    })
                  : m.coach_offer_cta({
                      plan: coachPlanName(offer),
                      price: coachPlanPriceLabel(offer, interval),
                    })}
            </Button>
            {chargedFrom && (
              <p
                className="text-center text-xs font-medium text-pretty"
                data-coach-no-charge
              >
                {freeDays
                  ? m.coach_offer_free_days_note({
                      date: chargedFrom.toLocaleDateString(getLocale(), {
                        dateStyle: 'long',
                      }),
                      price: coachPlanPriceLabel(offer, interval),
                    })
                  : m.coach_offer_no_charge_until({
                      date: chargedFrom.toLocaleDateString(getLocale(), {
                        dateStyle: 'long',
                      }),
                    })}
              </p>
            )}
            {termsAtCheckout && !changing && (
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
            {changing ? (
              <p className="text-center text-xs text-pretty text-muted-foreground">
                {paidTrialEnd
                  ? m.coach_offer_change_note_trial()
                  : m.coach_offer_change_note()}
              </p>
            ) : (
              <MigrationHelp
                className="text-center text-xs text-muted-foreground"
                onNavigate={onNavigate}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
