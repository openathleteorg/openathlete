import { useCurrentSubscription } from '@/api/subscription';
import { CoachOffer } from '@/components/paywall/coach-offer';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { purchaseChannel } from '@/utils/capacitor';
import { coachPlanOf } from '@/utils/coach-plans';
import { SettingsSection } from '@/views/dashboard/settings-view/settings-section';

import { CoachTrialButton } from './coach-trial';

/**
 * The Coach plans on the subscription page: the trial (to start, or
 * running), then Coach and Coach Pro. On the web only, and only where
 * coaching is limited: an instance that sells nothing shows none of it,
 * nor does someone whose earlier subscription already covers them.
 */
export function CoachPlansSection({
  analyticsSource,
}: {
  analyticsSource: string;
}) {
  const { data: subscription } = useCurrentSubscription();
  const coaching = subscription?.coaching;
  if (!subscription || !coaching || purchaseChannel() !== 'stripe') return null;
  if (coaching.legacy) {
    return (
      <p
        className="px-1 text-sm text-pretty text-muted-foreground"
        data-coach-legacy
      >
        {m.coach_legacy_note()}
      </p>
    );
  }
  const trialRunning =
    coaching.trial.status === 'running' &&
    coaching.trial.endsAt &&
    coachPlanOf(subscription) === null;

  return (
    <SettingsSection title={m.coach_plans_title()}>
      {trialRunning && coaching.trial.endsAt && (
        <p className="px-1 text-sm font-medium" data-coach-trial-running>
          {m.coach_trial_running({
            date: new Date(coaching.trial.endsAt).toLocaleDateString(
              getLocale(),
              { dateStyle: 'long' },
            ),
          })}
        </p>
      )}
      <CoachTrialButton source={analyticsSource} />
      <CoachOffer
        analyticsSource={analyticsSource}
        untitled
        className="rounded-2xl"
      />
    </SettingsSection>
  );
}
