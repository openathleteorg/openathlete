import { useMcpConnectionsQuery } from '@/api/mcp';
import { useCurrentSubscription } from '@/api/subscription';
import { m } from '@/paraglide/messages';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { purchaseChannel } from '@/utils/capacitor';
import { cn } from '@/utils/shadcn';
import { hasSupporterPerks, isActiveSupporter } from '@/utils/supporter';
import { Heart, X } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useState } from 'react';

import { PaywallDialog } from '../paywall/paywall-dialog';
import { Button } from '../ui/button';

/** Where the offer was reached from (PostHog, and the payment's source) */
export const AGENT_SUPPORT_CARD_SOURCE = 'agent_connected';

const DISMISSED_KEY = 'agent-support-card-dismissed';

/** Reported once per page load: coming back to the tab is not a view */
let reported = false;

/**
 * Next to the agents someone connected: connecting them is free, without a
 * limit, and here is who pays for it. Never on the consent page, where the
 * agent waits for its answer. Only where the web sells Supporter, and never
 * to someone who has its rights.
 */
export function AgentSupportCard({ className }: { className?: string }) {
  const { data: subscription } = useCurrentSubscription();
  const { data: connections = [] } = useMcpConnectionsQuery();
  const posthog = usePostHog();
  const [offerOpen, setOfferOpen] = useState(false);
  // shortcut: closed per browser, it comes back on another device; save it
  // on the account (as supportCampaignDismissed) if that bothers anyone
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem(DISMISSED_KEY) !== null,
  );
  const shown =
    !dismissed &&
    connections.length > 0 &&
    subscription !== undefined &&
    subscription.billingEnabled &&
    purchaseChannel() === 'stripe' &&
    !hasSupporterPerks(subscription) &&
    !isActiveSupporter(subscription);

  useEffect(() => {
    if (!shown || reported) return;
    reported = true;
    posthog?.capture(AnalyticsEvent.supporter_nudge_viewed, {
      source: AGENT_SUPPORT_CARD_SOURCE,
    });
  }, [shown, posthog]);

  if (!shown) return null;

  return (
    <section
      data-agent-support-card
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-dashed py-2 pr-1 pl-4',
        className,
      )}
    >
      <Heart aria-hidden className="size-4 shrink-0 text-primary" />
      <p className="min-w-0 flex-[1_1_16rem] py-1 text-sm text-pretty">
        {m.mcp_support_card()}
      </p>
      <div className="ml-auto flex items-center gap-1">
        <Button
          size="sm"
          className="rounded-full"
          onClick={() => {
            posthog?.capture(AnalyticsEvent.supporter_nudge_clicked, {
              source: AGENT_SUPPORT_CARD_SOURCE,
            });
            setOfferOpen(true);
          }}
        >
          {m.supporter_cta()}
        </Button>
        <button
          type="button"
          onClick={() => {
            localStorage.setItem(DISMISSED_KEY, '1');
            setDismissed(true);
          }}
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
        analyticsSource={AGENT_SUPPORT_CARD_SOURCE}
      />
    </section>
  );
}
