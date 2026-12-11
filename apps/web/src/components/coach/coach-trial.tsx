import {
  useCurrentSubscription,
  useMarkCoachTrialSeen,
  useStartCoachTrial,
} from '@/api/subscription';
import { MigrationHelp } from '@/components/coach/migration-help';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getPath } from '@/routes/paths';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { purchaseChannel } from '@/utils/capacitor';
import {
  COACH_PLAN_ATHLETES,
  coachPlanOf,
  coachPlansPath,
} from '@/utils/coach-plans';
import { cn } from '@/utils/shadcn';
import { Check, Users } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import {
  COACH_TOOLS_PREVIEW_DAYS,
  COACH_TRIAL_DAYS,
  CurrentSubscriptionDto,
  FREE_PLAN_MAX_ATHLETES,
} from '@openathlete/shared';

import { useYearReviewContext } from '../year-review/year-review-context';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days before its end from which the coach dashboard announces it */
const ENDING_NOTICE_DAYS = 5;

/** Days the coach dashboard announces the coach tools preview once given */
const PREVIEW_STARTED_NOTICE_DAYS = 3;

/** Athletes from which a free coach sees how close the limit is */
const COUNTER_FROM = FREE_PLAN_MAX_ATHLETES - 1;

function longDate(date: Date | string): string {
  return new Date(date).toLocaleDateString(getLocale(), { dateStyle: 'long' });
}

type Coaching = NonNullable<CurrentSubscriptionDto['coaching']>;

/**
 * Whether the user may start the Coach trial by hand: never used, and
 * nothing they have already gives what it would. Offered on the web only:
 * the mobile apps do not sell the plan it leads to.
 */
function canStartTrial(
  subscription: CurrentSubscriptionDto | undefined,
): subscription is CurrentSubscriptionDto & { coaching: Coaching } {
  return Boolean(
    subscription?.coaching &&
    subscription.coaching.trial.status === 'available' &&
    !subscription.coaching.legacy &&
    coachPlanOf(subscription) === null &&
    purchaseChannel() === 'stripe',
  );
}

/** "Try Coach for 30 days": starts the trial at once, with no card */
export function CoachTrialButton({
  source,
  className,
}: {
  /** Where the button was shown (PostHog) */
  source: string;
  className?: string;
}) {
  const { data: subscription } = useCurrentSubscription();
  const start = useStartCoachTrial();
  const posthog = usePostHog();
  if (!canStartTrial(subscription)) return null;

  const onClick = async () => {
    posthog?.capture(AnalyticsEvent.coach_trial_cta_clicked, { source });
    try {
      const updated = await start.mutateAsync();
      const endsAt = updated.coaching?.trial.endsAt;
      if (endsAt) {
        toast.success(m.coach_trial_started_toast({ date: longDate(endsAt) }));
      }
    } catch {
      toast.error(m.coach_trial_start_failed());
    }
  };

  return (
    <div className={cn('space-y-1', className)} data-coach-trial-cta>
      <Button
        variant="outline"
        className="h-11 w-full"
        onClick={onClick}
        disabled={start.isPending}
      >
        {start.isPending
          ? m.loading()
          : m.coach_trial_cta({ days: COACH_TRIAL_DAYS })}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        {m.coach_trial_cta_hint()}
      </p>
    </div>
  );
}

/**
 * Above the coach dashboard, what a coach should know of their limit: the
 * end of the trial when it is near, or how close a free account is to the
 * limit, with the trial to try. Nothing on an instance that sells nothing,
 * nor for someone whose plan already covers them.
 */
export function CoachLimitNotice({ className }: { className?: string }) {
  const { data: subscription } = useCurrentSubscription();
  const coaching = subscription?.coaching;
  if (!subscription || !coaching) return null;
  const sells = purchaseChannel() === 'stripe';

  if (coaching.trial.status === 'running' && coaching.trial.endsAt) {
    const left = new Date(coaching.trial.endsAt).getTime() - Date.now();
    // The paid plan took over: the trial's end changes nothing
    if (coachPlanOf(subscription) || coaching.legacy) return null;
    if (left > ENDING_NOTICE_DAYS * DAY_MS) return null;
    return (
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted px-4 py-3 text-sm',
          className,
        )}
        data-coach-trial-banner
      >
        <p className="text-pretty">
          {m.coach_trial_banner({ date: longDate(coaching.trial.endsAt) })}
        </p>
        {sells && (
          <Button size="sm" asChild>
            <Link to={coachPlansPath('coach_trial_banner')}>
              {m.coach_trial_see_plans()}
            </Link>
          </Button>
        )}
      </div>
    );
  }

  // The preview, as it starts and as it ends; the mobile apps, which sell
  // no coach plan, say nothing of tools that would lock again
  const previewEnd = coaching.previewEndsAt
    ? new Date(coaching.previewEndsAt).getTime()
    : 0;
  const now = Date.now();
  if (sells && previewEnd > now && !coachPlanOf(subscription)) {
    const ending = previewEnd - now <= ENDING_NOTICE_DAYS * DAY_MS;
    const starting =
      now - (previewEnd - COACH_TOOLS_PREVIEW_DAYS * DAY_MS) <=
      PREVIEW_STARTED_NOTICE_DAYS * DAY_MS;
    if (ending || starting) {
      const date = longDate(new Date(previewEnd));
      return (
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted px-4 py-3 text-sm',
            className,
          )}
          data-coach-tools-preview-banner
        >
          <p className="text-pretty">
            {ending
              ? m.coach_tools_preview_ending_banner({ date })
              : m.coach_tools_preview_started_banner({ date })}
          </p>
          {ending && (
            <Button size="sm" asChild>
              <Link to={coachPlansPath('coach_tools_preview_banner')}>
                {m.coach_trial_see_plans()}
              </Link>
            </Button>
          )}
        </div>
      );
    }
  }

  // Only the free limit is counted down: a paid plan's is its own matter
  if (
    subscription.maxAthletes !== FREE_PLAN_MAX_ATHLETES ||
    coaching.athletes < COUNTER_FROM
  ) {
    return null;
  }
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground',
        className,
      )}
      data-coach-free-counter
    >
      <span className="inline-flex items-center gap-2">
        <Users className="size-4" aria-hidden />
        {coaching.athletes > FREE_PLAN_MAX_ATHLETES
          ? // Athletes kept from the trial: the real number, never "5/5"
            m.coach_free_counter_over({
              count: coaching.athletes,
              max: FREE_PLAN_MAX_ATHLETES,
            })
          : m.coach_free_counter({
              count: coaching.athletes,
              max: FREE_PLAN_MAX_ATHLETES,
            })}
      </span>
      {canStartTrial(subscription) ? (
        <CoachTrialLink source="coach_dashboard" />
      ) : (
        sells && (
          <Link
            to={coachPlansPath('coach_dashboard')}
            className="underline underline-offset-4 hover:text-foreground"
          >
            {m.coach_trial_see_plans()}
          </Link>
        )
      )}
    </div>
  );
}

/** The trial as a quiet link, next to the counter */
function CoachTrialLink({ source }: { source: string }) {
  const start = useStartCoachTrial();
  const posthog = usePostHog();
  return (
    <button
      type="button"
      className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-foreground disabled:opacity-50"
      disabled={start.isPending}
      data-coach-trial-cta
      onClick={async () => {
        posthog?.capture(AnalyticsEvent.coach_trial_cta_clicked, { source });
        try {
          const updated = await start.mutateAsync();
          const endsAt = updated.coaching?.trial.endsAt;
          if (endsAt) {
            toast.success(
              m.coach_trial_started_toast({ date: longDate(endsAt) }),
            );
          }
        } catch {
          toast.error(m.coach_trial_start_failed());
        }
      }}
    >
      {m.coach_trial_cta({ days: COACH_TRIAL_DAYS })}
    </button>
  );
}

/**
 * Tells a coach that their trial started on its own: an athlete accepted
 * an invitation, or used their link, beyond the free limit, often while
 * the coach was away. Shown once, at their next visit, and recorded when
 * shown. The mobile apps say what the trial gives and name no plan to buy.
 */
export function CoachTrialDialog() {
  const { data: subscription } = useCurrentSubscription();
  const { mutate: markSeen } = useMarkCoachTrialSeen();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const posthog = usePostHog();
  const [shown, setShown] = useState<Coaching | null>(null);
  const marked = useRef(false);

  const { announcement } = useYearReviewContext();

  const coaching = subscription?.coaching ?? null;
  const onboarding = pathname.startsWith(getPath(['dashboard', 'onboarding']));
  // One announcement at a time: the year review goes first
  const due =
    Boolean(coaching?.trial.unseen) && !onboarding && announcement === 'none';

  useEffect(() => {
    if (!due || !coaching || marked.current) return;
    marked.current = true;
    setShown(coaching);
    markSeen();
    posthog?.capture(AnalyticsEvent.coach_trial_modal_viewed, {
      athletes: coaching.athletes,
    });
  }, [due, coaching, markSeen, posthog]);

  if (!shown) return null;
  const sells = purchaseChannel() === 'stripe';
  const close = () => setShown(null);
  const bullets = [
    m.coach_offer_perk_athletes({ coach: COACH_PLAN_ATHLETES }),
    m.coach_offer_perk_tools(),
    m.coach_offer_perk_messages(),
    m.coach_offer_perk_free_athletes(),
  ];

  return (
    <Dialog open onOpenChange={(next) => !next && close()}>
      <DialogContent className="sm:max-w-md" data-coach-trial-dialog>
        <DialogHeader>
          <DialogTitle className="text-xl text-balance">
            {shown.athletes > FREE_PLAN_MAX_ATHLETES
              ? m.coach_trial_modal_title({ count: shown.athletes })
              : m.coach_trial_modal_title_generic()}
          </DialogTitle>
          <DialogDescription className="pt-2 text-base text-pretty">
            {sells
              ? m.coach_trial_modal_body({
                  free: FREE_PLAN_MAX_ATHLETES,
                  days: COACH_TRIAL_DAYS,
                })
              : m.coach_trial_modal_body_plain({
                  days: COACH_TRIAL_DAYS,
                  coach: COACH_PLAN_ATHLETES,
                  free: FREE_PLAN_MAX_ATHLETES,
                })}
          </DialogDescription>
        </DialogHeader>
        {sells && (
          <>
            <ul className="space-y-2">
              {bullets.map((bullet) => (
                <li key={bullet} className="flex items-start gap-2 text-sm">
                  <Check className="mt-0.5 size-4 shrink-0 text-green-600" />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>
            <MigrationHelp
              className="text-sm text-muted-foreground"
              onNavigate={close}
              source="coach_trial"
            />
          </>
        )}
        <DialogFooter className="gap-2">
          {sells && (
            <Button
              variant="outline"
              className="h-11"
              onClick={() => {
                posthog?.capture(AnalyticsEvent.coach_trial_plans_clicked, {
                  source: 'coach_trial_modal',
                });
                close();
                navigate(coachPlansPath('coach_trial_modal'));
              }}
            >
              {m.coach_trial_see_plans()}
            </Button>
          )}
          <Button className="h-11" onClick={close}>
            {m.coach_trial_modal_ok()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
