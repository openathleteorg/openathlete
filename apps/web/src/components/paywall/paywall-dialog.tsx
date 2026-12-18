import { useCurrentSubscription } from '@/api/subscription';
import { SparklesIcon } from '@/components/ui/sparkles-icon';
import { useSpaceContext } from '@/contexts/space';
import { useFeature } from '@/hooks/use-feature';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { purchaseChannel } from '@/utils/capacitor';
import { coachPlanOf } from '@/utils/coach-plans';
import { HeartHandshake, Users } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  FEATURES,
  FREE_PLAN_MAX_ATHLETES,
  Feature,
  Offer,
} from '@openathlete/shared';

import { FEATURE_TEXTS } from '../supporter-perks/feature-texts';
import { formatFeatureDay } from '../supporter-perks/format-feature-day';
import { SupporterGoal } from '../supporter/supporter-goal';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { CoachOffer } from './coach-offer';
import { SupporterOffer } from './supporter-offer';

// 'support': the offer for its own sake, opened from a campaign banner
type PaywallReason = 'ai-feature' | 'athlete-limit' | 'feature' | 'support';

interface PaywallDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason?: PaywallReason;
  /** With reason "feature": the feature of FEATURES it is about */
  feature?: Feature;
  /** Where the paywall was opened from (PostHog). */
  analyticsSource?: string;
}

const REASON_EVENT: Record<PaywallReason, string> = {
  'ai-feature': 'ai_feature',
  'athlete-limit': 'athlete_limit',
  feature: 'feature',
  support: 'support',
};

/**
 * What lifts a limit: Supporter for the athlete's perks and the hosted AI,
 * the Coach plans for coaching beyond the free limit and the coach tools.
 */
export function PaywallDialog({
  open,
  onOpenChange,
  reason = 'ai-feature',
  feature,
  analyticsSource = 'paywall_dialog',
}: PaywallDialogProps) {
  const posthog = usePostHog();
  const navigate = useNavigate();
  const { data: subscription } = useCurrentSubscription();
  const isAIReason = reason === 'ai-feature';
  const featureKey = reason === 'feature' ? (feature ?? null) : null;
  const featureState = useFeature(featureKey ?? Feature.LAB);
  // Coaching beyond the free limit and the coach tools are the Coach
  // plans', new tools included: the API says 'early-access' only to a
  // Supporter who has the tool, or from a server older than this app
  // A coach at work who meets the AI: the Coach plans include it too, and
  // are what they came for. Only where they are sold: the stores keep
  // Supporter
  const coachSpace = useSpaceContext().space === 'COACH';
  const aiForCoach = isAIReason && coachSpace && purchaseChannel() === 'stripe';
  const forCoach =
    reason === 'athlete-limit' ||
    aiForCoach ||
    (featureKey !== null &&
      FEATURES[featureKey].perk === 'coachTools' &&
      !featureState.earlyAccess);
  // The limit the coach reached: the free one, or the Coach plan's
  const limit = subscription?.maxAthletes ?? FREE_PLAN_MAX_ATHLETES;
  const onCoachPlan = coachPlanOf(subscription) === Offer.COACH;

  useEffect(() => {
    if (!open) return;
    posthog?.capture(AnalyticsEvent.paywall_viewed, {
      reason: REASON_EVENT[reason],
      feature: featureKey,
      source: analyticsSource,
    });
    // Kept for the AI funnels built on it
    if (reason !== 'feature' && reason !== 'support') {
      posthog?.capture(AnalyticsEvent.ai_paywall_viewed, {
        reason: REASON_EVENT[reason],
        source: analyticsSource,
      });
    }
  }, [open, reason, featureKey, analyticsSource, posthog]);

  // The Android app neither sells nor points to a way to buy
  if (purchaseChannel() === null) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl">
              {m.subscription_unavailable_title()}
            </DialogTitle>
            <DialogDescription className="pt-2 text-base">
              {m.subscription_unavailable_in_app()}
            </DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    );
  }

  // The stores sell Supporter only: a coach is told of the limit, and of
  // nothing to buy here or elsewhere
  if (forCoach && purchaseChannel() !== 'stripe') {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl">
              {m.paywall_athlete_limit_title()}
            </DialogTitle>
            <DialogDescription className="pt-2 text-base">
              {m.paywall_athlete_limit_plain({ count: limit })}
            </DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {featureKey ? (
          <FeatureHeader feature={featureKey} />
        ) : reason === 'support' ? (
          // The offer carries its own heading and says why
          <DialogHeader className="sr-only">
            <DialogTitle>{m.supporter_cta()}</DialogTitle>
          </DialogHeader>
        ) : (
          <DialogHeader>
            <div className="mb-2 flex items-center gap-3">
              {isAIReason ? (
                <SparklesIcon className="size-7 text-primary" />
              ) : (
                <Users className="size-7 text-primary" />
              )}
              <DialogTitle className="text-xl">
                {aiForCoach
                  ? m.paywall_ai_coach_title()
                  : isAIReason
                    ? m.paywall_ai_feature_title()
                    : m.paywall_athlete_limit_title()}
              </DialogTitle>
            </div>
            <DialogDescription className="text-base">
              {aiForCoach
                ? m.paywall_ai_coach_description()
                : isAIReason
                  ? m.paywall_ai_feature_description()
                  : onCoachPlan
                    ? m.paywall_athlete_limit_coach({ count: limit })
                    : m.paywall_athlete_limit_description({
                        count: FREE_PLAN_MAX_ATHLETES,
                      })}
            </DialogDescription>
          </DialogHeader>
        )}

        {reason === 'support' && <SupporterGoal />}

        {forCoach ? (
          <CoachOffer
            analyticsSource={analyticsSource}
            feature={featureKey ?? undefined}
            onNavigate={() => onOpenChange(false)}
          />
        ) : (
          <SupporterOffer
            analyticsSource={analyticsSource}
            feature={featureKey ?? undefined}
          />
        )}

        {/* After the price and the button: who funds it, not before */}
        {featureKey && !forCoach && <SupporterGoal />}

        {isAIReason && (
          <Button
            variant="ghost"
            className="h-11"
            onClick={() => {
              onOpenChange(false);
              navigate(`${getPath(['dashboard', 'settings'])}?tab=ai`);
            }}
          >
            {m.paywall_ai_own_key()}
          </Button>
        )}
        {featureKey && !forCoach && (
          <Button
            variant="ghost"
            className="h-11"
            data-paywall-later
            onClick={() => onOpenChange(false)}
          >
            {m.supporter_nudge_later()}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** What the feature does, and when it opens to all */
function FeatureHeader({ feature }: { feature: Feature }) {
  const { availableToAllOn } = useFeature(feature);
  const texts = FEATURE_TEXTS[feature];
  return (
    <DialogHeader>
      <div className="mb-2 flex items-center gap-3">
        <HeartHandshake className="size-7 shrink-0 text-primary" />
        <DialogTitle className="text-xl">{texts.title()}</DialogTitle>
      </div>
      <DialogDescription className="text-base text-pretty">
        {texts.body()}
      </DialogDescription>
      {availableToAllOn && (
        <p className="text-sm text-pretty text-muted-foreground">
          {m.feature_paywall_early_access({
            date: formatFeatureDay(availableToAllOn),
          })}
        </p>
      )}
    </DialogHeader>
  );
}
