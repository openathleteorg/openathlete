import {
  useCurrentSubscription,
  useMarkCoachTrialSeen,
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
  coachPlanPriceLabel,
  coachPlansPath,
} from '@/utils/coach-plans';
import { cn } from '@/utils/shadcn';
import { isActiveSupporter } from '@/utils/supporter';
import { Check, Users } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import {
  BillingInterval,
  BillingProvider,
  COACH_TOOLS_PREVIEW_DAYS,
  COACH_TRIAL_DAYS,
  CurrentSubscriptionDto,
  FREE_PLAN_MAX_ATHLETES,
  Offer,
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
 * Whether a first Coach plan would start with its days without a charge:
 * never had, and nothing the user has already gives what the plan would.
 * Said on the web only: the mobile apps do not sell the plan.
 */
function freeDaysAvailable(
  subscription: CurrentSubscriptionDto | undefined,
): subscription is CurrentSubscriptionDto & { coaching: Coaching } {
  return Boolean(
    subscription?.coaching &&
    subscription.coaching.trial.status === 'available' &&
    !subscription.coaching.legacy &&
    coachPlanOf(subscription) === null &&
    // A Stripe subscription changes plan at once, prorated: no free days
    !(
      subscription.provider === BillingProvider.STRIPE &&
      isActiveSupporter(subscription)
    ) &&
    purchaseChannel() === 'stripe',
  );
}

/**
 * Above the coach dashboard, what a coach should know of their limit:
 * athletes who wait for room, the end of the earlier trial when it is near,
 * or how close a free account is to the limit, with what Coach costs. Nothing on an instance that sells nothing,
 * nor for someone whose plan already covers them.
 */
export function CoachLimitNotice({ className }: { className?: string }) {
  const { data: subscription } = useCurrentSubscription();
  const coaching = subscription?.coaching;
  if (!subscription || !coaching) return null;
  const sells = purchaseChannel() === 'stripe';

  // Athletes who answered while there was no room: the first thing to know.
  // The mobile apps say it too, without the plans they do not sell
  if (coaching.waitingAthletes > 0) {
    return (
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted px-4 py-3 text-sm',
          className,
        )}
        data-coach-waiting-banner
      >
        <p className="text-pretty">
          {coaching.waitingAthletes === 1
            ? m.coach_waiting_banner_one()
            : m.coach_waiting_banner_many({ count: coaching.waitingAthletes })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link to={`${getPath(['dashboard', 'settings'])}?tab=invitations`}>
              {m.coach_waiting_banner_requests()}
            </Link>
          </Button>
          {sells && (
            <Button size="sm" asChild>
              <Link to={coachPlansPath('coach_waiting_banner')}>
                {m.coach_trial_see_plans()}
              </Link>
            </Button>
          )}
        </div>
      </div>
    );
  }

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
      {sells && (
        <Link
          to={coachPlansPath('coach_dashboard')}
          className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-foreground"
          data-coach-free-counter-cta
        >
          {freeDaysAvailable(subscription)
            ? m.coach_free_counter_cta({
                days: COACH_TRIAL_DAYS,
                price: coachPlanPriceLabel(Offer.COACH, BillingInterval.MONTH),
              })
            : m.coach_trial_see_plans()}
        </Link>
      )}
    </div>
  );
}

/**
 * Where a coach invites athletes: how many free places are left and, once
 * the addresses go beyond them, that the athletes who accept will wait for
 * room. Nothing on an instance that sells nothing, nor once a plan lifts the
 * free limit; the mobile apps name no plan.
 */
export function FreeAthleteSlots({
  adding,
  onSeePlans,
}: {
  /** Addresses about to be invited */
  adding: number;
  /** Opens the coach plans; without it, no button */
  onSeePlans?: () => void;
}) {
  const { data: subscription } = useCurrentSubscription();
  const coaching = subscription?.coaching;
  if (!coaching || subscription.maxAthletes !== FREE_PLAN_MAX_ATHLETES) {
    return null;
  }
  const left = Math.max(0, FREE_PLAN_MAX_ATHLETES - coaching.athletes);
  const sells = purchaseChannel() === 'stripe';
  return (
    <div className="flex flex-col gap-2 text-sm" data-free-athlete-slots>
      <p className="inline-flex items-center gap-2 text-muted-foreground">
        <Users className="size-4" aria-hidden />
        {m.coach_free_counter({
          count: Math.min(coaching.athletes, FREE_PLAN_MAX_ATHLETES),
          max: FREE_PLAN_MAX_ATHLETES,
        })}
      </p>
      {adding > left && (
        <div className="flex flex-col gap-2 rounded-md bg-muted p-3 sm:flex-row sm:items-center">
          <p className="flex-1 text-pretty" aria-live="polite">
            {m.invite_free_slots_wait({ left })}
          </p>
          {sells && onSeePlans && (
            <Button
              type="button"
              size="sm"
              className="max-md:h-11"
              onClick={onSeePlans}
            >
              {freeDaysAvailable(subscription)
                ? m.coach_free_counter_cta({
                    days: COACH_TRIAL_DAYS,
                    price: coachPlanPriceLabel(
                      Offer.COACH,
                      BillingInterval.MONTH,
                    ),
                  })
                : m.coach_trial_see_plans()}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Tells a coach that their trial started on its own: until December 2026,
 * an athlete joining beyond the free limit started one, often while the
 * coach was away. Shown once, at their next visit, and recorded when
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
    m.coach_offer_perk_free_athletes({ free: FREE_PLAN_MAX_ATHLETES }),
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
