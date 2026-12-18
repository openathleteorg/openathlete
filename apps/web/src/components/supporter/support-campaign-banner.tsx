import { useCurrentSubscription } from '@/api/subscription';
import { subscriptionKeys } from '@/api/subscription/subscription.keys';
import { useUpdateAccountMutation } from '@/api/user';
import { useSpaceContext } from '@/contexts/space';
import { m } from '@/paraglide/messages';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { purchaseChannel } from '@/utils/capacitor';
import { cn } from '@/utils/shadcn';
import { useQueryClient } from '@tanstack/react-query';
import { Heart, X } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useState } from 'react';

import { CurrentSubscriptionDto } from '@openathlete/shared';

import { PaywallDialog } from '../paywall/paywall-dialog';
import { Button } from '../ui/button';

/** Where the offer was reached from (PostHog, and the payment's source) */
export const SUPPORT_CAMPAIGN_BANNER_SOURCE = 'campaign_banner';

/** Reported once per page load: coming back to the dashboard is not a view */
let reported = false;

/**
 * The banner of a support campaign, at the top of the dashboard: the share
 * of the running costs the Supporters cover, and a way to take part, which
 * opens the offer on the spot (sent to the settings, most never reached it). The
 * server decides who sees it and when (never a Supporter, never outside the
 * campaign); closed, it comes back once for the campaign's last days. Builds
 * that sell nothing never show it.
 */
export function SupportCampaignBanner({ className }: { className?: string }) {
  const { data: subscription } = useCurrentSubscription();
  const { mutate: updateAccount } = useUpdateAccountMutation();
  const queryClient = useQueryClient();
  const posthog = usePostHog();
  const campaign = subscription?.supportCampaign ?? null;
  const [offerOpen, setOfferOpen] = useState(false);
  // Supporter is the athlete's plan: a coach at work is not asked for it
  const { space } = useSpaceContext();
  const shown =
    Boolean(campaign?.banner) &&
    purchaseChannel() !== null &&
    space !== 'COACH';

  useEffect(() => {
    if (!shown || reported) return;
    reported = true;
    posthog?.capture(AnalyticsEvent.supporter_nudge_viewed, {
      source: SUPPORT_CAMPAIGN_BANNER_SOURCE,
    });
  }, [shown, posthog]);

  if (!shown || !campaign) return null;

  const dismiss = () => {
    queryClient.setQueryData<CurrentSubscriptionDto>(
      subscriptionKeys.current(),
      (old) =>
        old?.supportCampaign
          ? {
              ...old,
              supportCampaign: { ...old.supportCampaign, banner: false },
            }
          : old,
    );
    updateAccount({ supportCampaignDismissed: true });
  };

  const { coveragePercent } = campaign;
  const text =
    coveragePercent === null
      ? m.support_campaign_banner_no_figure()
      : coveragePercent >= 100
        ? m.support_campaign_banner_reached()
        : m.support_campaign_banner({ pct: coveragePercent });

  return (
    <section
      data-support-campaign={campaign.phase}
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-muted py-2 pr-1 pl-4',
        className,
      )}
    >
      <Heart aria-hidden className="size-4 shrink-0 text-primary" />
      <p className="min-w-0 flex-[1_1_16rem] py-1 text-sm text-pretty">
        {campaign.phase === 'last-days' && (
          <strong className="font-semibold">
            {m.support_campaign_last_days()}{' '}
          </strong>
        )}
        {text}
      </p>
      <div className="ml-auto flex items-center gap-1">
        <Button
          size="sm"
          className="rounded-full"
          onClick={() => {
            posthog?.capture(AnalyticsEvent.supporter_nudge_clicked, {
              source: SUPPORT_CAMPAIGN_BANNER_SOURCE,
            });
            setOfferOpen(true);
          }}
        >
          {m.support_campaign_cta()}
        </Button>
        <button
          type="button"
          onClick={dismiss}
          aria-label={m.ui_close()}
          className="flex size-11 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>
      <PaywallDialog
        open={offerOpen}
        onOpenChange={setOfferOpen}
        reason="support"
        analyticsSource={SUPPORT_CAMPAIGN_BANNER_SOURCE}
      />
    </section>
  );
}
