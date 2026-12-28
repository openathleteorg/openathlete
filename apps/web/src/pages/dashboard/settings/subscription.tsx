import {
  useCancelSubscription,
  useCreateCheckout,
  useCurrentSubscription,
  useCustomerPortal,
  useInvoices,
  useResumeSubscription,
} from '@/api/subscription';
import { CoachPlansSection } from '@/components/coach/coach-plans-section';
import { ConfirmAction } from '@/components/confirm-action';
import {
  SupporterOffer,
  TierPicker,
} from '@/components/paywall/supporter-offer';
import { SupporterBadgeSettings } from '@/components/supporter-perks/supporter-badge-settings';
import { SupporterGoal } from '@/components/supporter/supporter-goal';
import { SupporterWallSettings } from '@/components/supporter/supporter-wall';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useSpaceContext } from '@/contexts/space';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { type StoreChannel, purchaseChannel } from '@/utils/capacitor';
import { manageStoreSubscription } from '@/utils/store';
import {
  coachesSomeone,
  freePlanSections,
  money,
  priceWithDiscount,
  shortDate,
} from '@/utils/subscription-page';
import {
  defaultSupporterTier,
  sameTierIn,
  supporterIntervalName,
  supporterPriceLabel,
  supporterTiers,
  termsOfSaleUrl,
} from '@/utils/supporter';
import {
  SettingsEmpty,
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from '@/views/dashboard/settings-view/settings-section';
import { Download, ExternalLink, FileText } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import {
  BillingInterval,
  BillingProvider,
  FREE_PLAN_MAX_ATHLETES,
  ONCE_PAYMENT_MONTHS,
  SubscriptionPlan,
  SubscriptionStatus,
  offerSourceSchema,
} from '@openathlete/shared';

const PLAN_NAMES: Record<SubscriptionPlan, () => string> = {
  [SubscriptionPlan.FREE]: m.plan_free_name,
  [SubscriptionPlan.SUPPORTER]: m.plan_supporter_name,
  [SubscriptionPlan.COACH]: m.plan_coach_name,
  [SubscriptionPlan.COACH_PRO]: m.plan_coach_pro_name,
};

const subscriptionStatusMap: Record<SubscriptionStatus, string> = {
  [SubscriptionStatus.ACTIVE]: m.subscription_status_active(),
  [SubscriptionStatus.TRIALING]: m.subscription_status_trialing(),
  [SubscriptionStatus.CANCELED]: m.subscription_status_canceled(),
  [SubscriptionStatus.PAST_DUE]: m.subscription_status_past_due(),
  [SubscriptionStatus.INCOMPLETE]: m.subscription_status_incomplete(),
  [SubscriptionStatus.INCOMPLETE_EXPIRED]:
    m.subscription_status_incomplete_expired(),
  [SubscriptionStatus.UNPAID]: m.subscription_status_unpaid(),
};

const invoiceStatusMap: Record<string, string> = {
  paid: m.invoice_status_paid(),
  open: m.invoice_status_open(),
  draft: m.invoice_status_draft(),
  void: m.invoice_status_void(),
  uncollectible: m.invoice_status_uncollectible(),
};

function isSubscriptionActive(status: SubscriptionStatus): boolean {
  return (
    status === SubscriptionStatus.ACTIVE ||
    status === SubscriptionStatus.TRIALING
  );
}

export function SubscriptionSettingsPage() {
  const { data: subscription, isLoading } = useCurrentSubscription();
  const { data: invoices } = useInvoices();
  const cancelMutation = useCancelSubscription();
  const resumeMutation = useResumeSubscription();
  const portalMutation = useCustomerPortal();
  const createCheckout = useCreateCheckout();
  const posthog = usePostHog();
  const { space } = useSpaceContext();
  const isCoach = space === 'COACH';

  // Back from Stripe. Paying and leaving unpaid are both reported by the
  // server, from Stripe's events: the browser's own event depended on the
  // analytics consent and was lost
  const [searchParams] = useSearchParams();
  // A banner or a mention that led here names itself, for the funnels
  const from = offerSourceSchema.safeParse(searchParams.get('source'));
  const offerSource = from.success ? from.data : 'subscription_settings';

  const [isLoadingPortal, setIsLoadingPortal] = useState(false);
  // The renewal notice links straight to the cancellation: `?cancel=1`
  // opens its confirmation, where one more click cancels
  const [cancelOpen, setCancelOpen] = useState(
    () => searchParams.get('cancel') === '1',
  );
  const [extendOpen, setExtendOpen] = useState(false);
  const channel = purchaseChannel();

  const handleManageBilling = async () => {
    setIsLoadingPortal(true);
    try {
      posthog?.capture(AnalyticsEvent.subscription_manage_billing_opened);
      const returnUrl = `${window.location.origin}/dashboard/settings?tab=subscription`;
      const { url } = await portalMutation.mutateAsync(returnUrl);
      window.location.href = url;
    } catch {
      toast.error(m.subscription_portal_error());
      setIsLoadingPortal(false);
    }
  };

  const handleCancel = async () => {
    try {
      await cancelMutation.mutateAsync();
      posthog?.capture('subscription_cancelled');
      toast.success(m.subscription_cancel_success());
      setCancelOpen(false);
    } catch {
      toast.error(m.subscription_cancel_error());
    }
  };

  /** Another one-time payment: its months come after the ones running */
  const handleExtend = async () => {
    const settingsUrl = `${window.location.origin}/dashboard/settings?tab=subscription`;
    const amountCents = defaultSupporterTier(BillingInterval.ONCE);
    posthog?.capture(AnalyticsEvent.supporter_cta_clicked, {
      source: 'once_extend',
      feature: null,
      option: BillingInterval.ONCE,
      amount_cents: amountCents,
      terms_accepted: true,
    });
    try {
      const { url } = await createCheckout.mutateAsync({
        interval: BillingInterval.ONCE,
        amountCents,
        // Accepted in the dialog, which links the terms in force
        acceptTerms: true,
        successUrl: `${settingsUrl}&success=true`,
        cancelUrl: `${settingsUrl}&canceled=true`,
        source: 'once_extend',
      });
      window.location.href = url;
    } catch {
      toast.error(m.subscription_checkout_error());
    }
  };

  const handleResume = async () => {
    try {
      await resumeMutation.mutateAsync();
      posthog?.capture('subscription_resumed');
      toast.success(m.subscription_resume_success());
    } catch {
      toast.error(m.subscription_resume_error());
    }
  };

  if (isLoading) {
    return <div>{m.loading()}</div>;
  }

  if (!subscription) {
    return <div>{m.subscription_not_found()}</div>;
  }

  const plan = subscription.plan as SubscriptionPlan;
  const status = subscription.status as SubscriptionStatus;
  const interval = subscription.billingInterval;

  // A lapsed Supporter subscription leaves the free plan
  if (plan === SubscriptionPlan.FREE || !isSubscriptionActive(status)) {
    // The Android app neither sells nor points to a way to buy
    if (channel === null) {
      return (
        <SettingsSection
          title={m.subscription_free_title()}
          description={m.subscription_unavailable_in_app()}
        />
      );
    }
    const supporter = (
      <SettingsSection
        title={m.subscription_free_title()}
        description={m.subscription_free_description({
          count: FREE_PLAN_MAX_ATHLETES,
        })}
      >
        <SupporterGoal />
        <SupporterOffer analyticsSource={offerSource} className="rounded-2xl" />
      </SettingsSection>
    );
    const sections = freePlanSections(subscription, isCoach);
    return (
      <div className="space-y-8">
        {sections.map((section) =>
          section === 'coach' ? (
            <CoachPlansSection key={section} analyticsSource={offerSource} />
          ) : (
            <div key={section}>{supporter}</div>
          ),
        )}
      </div>
    );
  }

  // The store that bills the subscription, when one does
  const billingStore: StoreChannel | null =
    subscription.provider === BillingProvider.APPLE
      ? 'app-store'
      : subscription.provider === BillingProvider.GOOGLE
        ? 'play-store'
        : null;
  const billedByStore = billingStore !== null;
  // Stripe is managed on the web only; a store's subscription in that
  // store's app, and everywhere else the page says where. The other apps
  // show the subscription without managing it
  // Rights granted by hand have no Stripe customer: nothing to manage
  const managesStripe =
    channel === 'stripe' && !billedByStore && subscription.stripeBilling;
  const managesStore = billedByStore && channel === billingStore;
  // A one-time payment: an end, nothing that renews, nothing to cancel
  const once = interval === BillingInterval.ONCE;
  // In the language of the app: the date is part of a sentence
  const endsOn = subscription.currentPeriodEnd
    ? new Date(subscription.currentPeriodEnd).toLocaleDateString(getLocale(), {
        dateStyle: 'long',
      })
    : null;

  return (
    <div className="space-y-8">
      <SettingsSection
        title={m.subscription_current()}
        description={m.subscription_supporter_thanks()}
      >
        <SettingsPanel>
          <SettingsRow
            title={m.subscription_plan()}
            description={
              subscription.isFounder && m.subscription_founder_description()
            }
          >
            <span className="flex flex-wrap items-center justify-end gap-2 text-sm text-muted-foreground">
              {subscription.isFounder && (
                <Badge variant="secondary">
                  {m.subscription_founder_badge()}
                </Badge>
              )}
              {PLAN_NAMES[plan]()}
              {interval &&
                ` · ${
                  // A store bills its own price point, and shows it
                  billedByStore || subscription.amountCents === null
                    ? supporterIntervalName(interval)
                    : priceWithDiscount(subscription, interval)
                }`}
            </span>
          </SettingsRow>
          <SettingsRow title={m.subscription_status()}>
            <span className="text-sm text-muted-foreground">
              {subscriptionStatusMap[
                subscription.status as SubscriptionStatus
              ] || subscription.status}
            </span>
          </SettingsRow>
          {once && endsOn && (
            <SettingsRow
              data-once-support
              title={m.subscription_once_active({ date: endsOn })}
              description={m.subscription_once_description()}
            />
          )}
          {!once &&
            subscription.currentPeriodStart &&
            subscription.currentPeriodEnd && (
              <SettingsRow
                title={m.subscription_period()}
                description={
                  subscription.cancelAtPeriodEnd && (
                    <span className="text-orange-600">
                      {m.subscription_cancel_at_period_end()}
                    </span>
                  )
                }
              >
                <span className="text-sm text-muted-foreground">
                  {shortDate(subscription.currentPeriodStart)} –{' '}
                  {shortDate(subscription.currentPeriodEnd)}
                </span>
              </SettingsRow>
            )}
        </SettingsPanel>

        {/* Billed by a store this build is not the app of: say where */}
        {billedByStore && !managesStore && (
          <p className="px-1 text-sm text-muted-foreground">
            {billingStore === 'play-store'
              ? m.subscription_managed_by_play_store()
              : m.subscription_managed_by_app_store()}
          </p>
        )}

        {managesStore && billingStore && (
          <Button
            variant="outline"
            onClick={() => manageStoreSubscription(billingStore)}
            className="w-full sm:w-auto"
          >
            {m.subscription_manage_app_store()}
          </Button>
        )}

        {managesStripe && once && subscription.oncePaymentAvailable && (
          <Button
            variant="outline"
            onClick={() => setExtendOpen(true)}
            disabled={createCheckout.isPending}
            className="w-full sm:w-auto"
          >
            {m.subscription_once_extend()}
          </Button>
        )}

        {managesStripe && !once && (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button
              variant="outline"
              onClick={handleManageBilling}
              disabled={isLoadingPortal}
              className="w-full sm:w-auto"
            >
              <ExternalLink className="size-4" />
              {m.subscription_manage_billing()}
            </Button>
            {subscription.cancelAtPeriodEnd ? (
              <Button
                onClick={handleResume}
                disabled={resumeMutation.isPending}
                className="w-full sm:w-auto"
              >
                {m.subscription_resume()}
              </Button>
            ) : (
              <Button
                variant="ghost"
                onClick={() => setCancelOpen(true)}
                disabled={cancelMutation.isPending}
                className="w-full text-destructive-foreground sm:ml-auto sm:w-auto"
              >
                {m.subscription_cancel()}
              </Button>
            )}
          </div>
        )}
        <SupporterGoal />
      </SettingsSection>

      <SupporterWallSettings
        show={subscription.showOnSupporterWall}
        wallName={subscription.wallName}
      />

      <SupporterBadgeSettings show={subscription.showSupporterBadge} />

      {/* A coach plan changes here; a Supporter who coaches may take one,
          also when a store bills them and will not renew */}
      {(coachesSomeone(subscription) || isCoach) &&
        (!subscription.cancelAtPeriodEnd || billedByStore) && (
          <CoachPlansSection analyticsSource={offerSource} />
        )}

      {managesStripe &&
        interval &&
        !once &&
        // The tiers are Supporter's: a coach plan has one price
        plan === SubscriptionPlan.SUPPORTER &&
        !subscription.cancelAtPeriodEnd && (
          <ChangeContribution
            interval={interval}
            amountCents={subscription.amountCents}
            isFounder={subscription.isFounder}
            onChange={async (next) => {
              const settingsUrl = `${window.location.origin}/dashboard/settings?tab=subscription`;
              try {
                await createCheckout.mutateAsync({
                  ...next,
                  // Confirmed under the terms in force, which the dialog links
                  acceptTerms: true,
                  successUrl: settingsUrl,
                  cancelUrl: settingsUrl,
                });
                posthog?.capture('subscription_tier_changed', {
                  interval: next.interval,
                  amount_cents: next.amountCents,
                });
                toast.success(m.subscription_switch_success());
              } catch {
                toast.error(m.subscription_checkout_error());
              }
            }}
            isPending={createCheckout.isPending}
          />
        )}

      {managesStripe && (
        <SettingsSection title={m.subscription_invoices()}>
          {!invoices || invoices.length === 0 ? (
            <SettingsEmpty>{m.subscription_no_invoices()}</SettingsEmpty>
          ) : (
            <SettingsPanel>
              {invoices.map((invoice) => (
                <SettingsRow
                  key={invoice.id}
                  leading={<FileText className="size-5" />}
                  title={money(invoice.amount, invoice.currency)}
                  description={`${shortDate(invoice.createdAt)} · ${
                    invoiceStatusMap[invoice.status.toLowerCase()] ||
                    invoice.status
                  }`}
                >
                  {invoice.invoiceUrl && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="max-md:w-11"
                      aria-label={m.subscription_view_invoice()}
                      onClick={() => window.open(invoice.invoiceUrl!, '_blank')}
                    >
                      <ExternalLink className="size-4" />
                    </Button>
                  )}
                  {invoice.invoicePdf && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="max-md:w-11"
                      aria-label={m.subscription_download_invoice()}
                      onClick={() => window.open(invoice.invoicePdf!, '_blank')}
                    >
                      <Download className="size-4" />
                    </Button>
                  )}
                </SettingsRow>
              ))}
            </SettingsPanel>
          )}
        </SettingsSection>
      )}
      {/* No checkbox on the way to the payment: the terms are accepted here */}
      <ConfirmAction
        open={extendOpen}
        onClose={() => setExtendOpen(false)}
        onConfirm={handleExtend}
        title={m.subscription_once_extend()}
        message={m.subscription_once_extend_confirm({
          price: supporterPriceLabel(
            BillingInterval.ONCE,
            defaultSupporterTier(BillingInterval.ONCE),
          ),
          months: ONCE_PAYMENT_MONTHS,
          date: endsOn ?? '',
        })}
        confirmText={m.subscription_once_extend()}
        isLoading={createCheckout.isPending}
      >
        <a
          href={termsOfSaleUrl()}
          target="_blank"
          rel="noopener noreferrer"
          className="mb-4 inline-flex min-h-11 items-center text-sm underline underline-offset-4"
        >
          {m.supporter_terms_link()}
        </a>
      </ConfirmAction>
      <ConfirmAction
        // Only where the button is: a subscription Stripe renews, not
        // already set to end
        open={
          cancelOpen &&
          managesStripe &&
          !once &&
          !subscription.cancelAtPeriodEnd
        }
        onClose={() => setCancelOpen(false)}
        onConfirm={handleCancel}
        title={m.subscription_cancel()}
        message={
          // A plan paid during the Coach trial: nothing charged yet
          subscription.status === SubscriptionStatus.TRIALING &&
          subscription.currentPeriodEnd
            ? m.subscription_cancel_trial_confirm({
                date: new Date(
                  subscription.currentPeriodEnd,
                ).toLocaleDateString(getLocale(), { dateStyle: 'long' }),
              })
            : m.subscription_cancel_confirm()
        }
        isLoading={cancelMutation.isPending}
      />
    </div>
  );
}

/**
 * Another tier or interval for a Stripe Supporter, at once and prorated.
 * A founder may leave their old price; they stay a founder.
 */
function ChangeContribution({
  interval,
  amountCents,
  isFounder,
  onChange,
  isPending,
}: {
  interval: BillingInterval;
  amountCents: number | null;
  isFounder: boolean;
  onChange: (next: {
    interval: BillingInterval;
    amountCents: number;
  }) => Promise<void>;
  isPending: boolean;
}) {
  const [nextInterval, setNextInterval] = useState(interval);
  const [nextAmount, setNextAmount] = useState(() =>
    amountCents !== null && supporterTiers(interval).includes(amountCents)
      ? amountCents
      : defaultSupporterTier(interval),
  );
  const unchanged = nextInterval === interval && nextAmount === amountCents;
  const [confirming, setConfirming] = useState(false);

  return (
    <SettingsSection
      title={m.subscription_change_title()}
      description={m.subscription_change_description()}
    >
      <SettingsPanel padded className="space-y-4 divide-y-0">
        <div
          role="radiogroup"
          aria-label={m.supporter_interval_label()}
          className="grid grid-cols-2 gap-2"
        >
          {[BillingInterval.MONTH, BillingInterval.YEAR].map((option) => (
            <Button
              key={option}
              type="button"
              role="radio"
              aria-checked={nextInterval === option}
              variant={nextInterval === option ? 'secondary' : 'outline'}
              className="h-11"
              onClick={() => {
                setNextAmount(sameTierIn(nextAmount, nextInterval, option));
                setNextInterval(option);
              }}
            >
              {supporterIntervalName(option)}
            </Button>
          ))}
        </div>
        <TierPicker
          tiers={supporterTiers(nextInterval)}
          value={nextAmount}
          onChange={setNextAmount}
          label={(tier) => supporterPriceLabel(nextInterval, tier)}
        />
        {isFounder && !unchanged && (
          <p className="text-sm text-muted-foreground">
            {m.subscription_founder_price_warning()}
          </p>
        )}
        <Button
          className="h-11 w-full sm:w-auto"
          disabled={unchanged || isPending}
          onClick={() => setConfirming(true)}
        >
          {isPending ? m.loading() : m.subscription_change_cta()}
        </Button>
      </SettingsPanel>
      {/* No payment page on a change: the terms are accepted here */}
      <ConfirmAction
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          await onChange({ interval: nextInterval, amountCents: nextAmount });
          setConfirming(false);
        }}
        title={m.subscription_change_title()}
        message={m.subscription_change_confirm({
          price: supporterPriceLabel(nextInterval, nextAmount),
        })}
        confirmText={m.subscription_change_cta()}
        isLoading={isPending}
      >
        <a
          href={termsOfSaleUrl()}
          target="_blank"
          rel="noopener noreferrer"
          className="mb-4 inline-flex min-h-11 items-center text-sm underline underline-offset-4"
        >
          {m.supporter_terms_link()}
        </a>
      </ConfirmAction>
    </SettingsSection>
  );
}
