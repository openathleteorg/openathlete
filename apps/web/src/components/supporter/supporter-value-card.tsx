import { useCurrentSubscription } from '@/api/subscription';
import { subscriptionKeys } from '@/api/subscription/subscription.keys';
import { useUpdateAccountMutation } from '@/api/user';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { purchaseChannel } from '@/utils/capacitor';
import { cn } from '@/utils/shadcn';
import { useQueryClient } from '@tanstack/react-query';
import { Heart, X } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';

import {
  CurrentSubscriptionDto,
  SupporterValueMoment,
} from '@openathlete/shared';

import { Button } from '../ui/button';

/** Where the offer was reached from (PostHog, and the payment's source) */
export const SUPPORTER_VALUE_CARD_SOURCE = 'value_moment';

/** Reported once per page load: coming back to the dashboard is not a view */
let reported = false;

const MOMENT_TEXT: Record<SupporterValueMoment, () => string> = {
  import_done: m.supporter_value_import_done,
  watch_sessions_10: m.supporter_value_watch_sessions_10,
  active_30d: m.supporter_value_active_30d,
};

/**
 * One support card after the app proved useful (history imported, 10th
 * session sent to a watch, a month of regular training), outside of a
 * campaign. The server decides when (never to a Supporter, one card every
 * 30 days at most); closed or followed, it is gone on every device. Builds
 * that sell nothing never show it.
 */
export function SupporterValueCard({ className }: { className?: string }) {
  const { data: subscription } = useCurrentSubscription();
  const { mutate: updateAccount } = useUpdateAccountMutation();
  const queryClient = useQueryClient();
  const posthog = usePostHog();
  const card = subscription?.supporterValueCard ?? null;
  const shown = card !== null && purchaseChannel() !== null;

  useEffect(() => {
    if (!shown || !card || reported) return;
    reported = true;
    posthog?.capture(AnalyticsEvent.supporter_nudge_viewed, {
      source: SUPPORTER_VALUE_CARD_SOURCE,
      moment: card.moment,
    });
  }, [shown, card, posthog]);

  if (!shown || !card) return null;

  const done = () => {
    queryClient.setQueryData<CurrentSubscriptionDto>(
      subscriptionKeys.current(),
      (old) => (old ? { ...old, supporterValueCard: null } : old),
    );
    updateAccount({ supporterValueCardDismissed: true });
  };

  const { coveragePercent } = card;
  const why =
    coveragePercent === null
      ? m.supporter_value_no_figure()
      : coveragePercent >= 100
        ? m.supporter_value_reached()
        : m.supporter_value_coverage({ pct: coveragePercent });

  return (
    <section
      data-supporter-value-card={card.moment}
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-dashed py-2 pr-1 pl-4',
        className,
      )}
    >
      <Heart aria-hidden className="size-4 shrink-0 text-primary" />
      <p className="min-w-0 flex-[1_1_16rem] py-1 text-sm text-pretty">
        <strong className="font-semibold">{MOMENT_TEXT[card.moment]()}</strong>{' '}
        {why}
      </p>
      <div className="ml-auto flex items-center gap-1">
        <Button asChild size="sm" className="rounded-full">
          <Link
            to={`${getPath(['dashboard', 'settings'])}?tab=subscription&source=${SUPPORTER_VALUE_CARD_SOURCE}`}
            onClick={() => {
              posthog?.capture(AnalyticsEvent.supporter_nudge_clicked, {
                source: SUPPORTER_VALUE_CARD_SOURCE,
                moment: card.moment,
              });
              done();
            }}
          >
            {m.supporter_cta()}
          </Link>
        </Button>
        <button
          type="button"
          onClick={done}
          aria-label={m.ui_close()}
          className="flex size-11 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>
    </section>
  );
}
