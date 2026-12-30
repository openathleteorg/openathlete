import { useStatisticsVolumeQuery } from '@/api/statistics';
import { useCurrentSubscription } from '@/api/subscription';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getPath } from '@/routes/paths';
import { purchaseChannel } from '@/utils/capacitor';
import { coachPlansPath } from '@/utils/coach-plans';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, ChevronRight } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';

import { COACH_TRIAL_DAYS, FREE_PLAN_MAX_ATHLETES } from '@openathlete/shared';

import { lastWeeksRange } from './onboarding-flow';
import { StepHeader } from './onboarding-steps';

function ImportedSummary({
  athleteId,
  range,
  importing,
}: {
  athleteId: number;
  range: { from: Date; to: Date };
  importing: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const { data: volume } = useStatisticsVolumeQuery(
    { athleteId, from: range.from, to: range.to },
    true,
  );
  const weeks = useMemo(
    () =>
      (volume?.buckets ?? []).map((bucket) => ({
        period: bucket.period,
        seconds: bucket.sports.reduce((sum, s) => sum + s.movingTime, 0),
        count: bucket.sports.reduce((sum, s) => sum + s.count, 0),
      })),
    [volume],
  );
  const count = weeks.reduce((sum, week) => sum + week.count, 0);
  const hours = Math.round(
    weeks.reduce((sum, week) => sum + week.seconds, 0) / 3600,
  );
  const max = Math.max(1, ...weeks.map((week) => week.seconds));
  const numbers = new Intl.NumberFormat(getLocale());

  if (count === 0) {
    return importing ? (
      <p className="bg-secondary rounded-xl px-4 py-3 text-sm">
        {m.onboarding_done_importing()}
      </p>
    ) : null;
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border px-4 py-4">
      <span className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
        {m.onboarding_done_weeks()}
      </span>
      <div className="flex gap-8">
        <div className="flex flex-col">
          <span className="text-2xl font-bold tabular-nums">
            {numbers.format(count)}
          </span>
          <span className="text-muted-foreground text-sm">
            {m.onboarding_done_activities()}
          </span>
        </div>
        <div className="flex flex-col">
          <span className="text-2xl font-bold tabular-nums">
            {numbers.format(hours)}
          </span>
          <span className="text-muted-foreground text-sm">
            {m.onboarding_done_hours()}
          </span>
        </div>
      </div>
      <div
        role="img"
        aria-label={m.onboarding_done_week_chart()}
        className="flex h-14 items-end gap-1"
      >
        {weeks.map((week, index) => (
          <motion.span
            key={week.period}
            className="bg-chart-5 flex-1 rounded-t-sm"
            style={{ minHeight: week.seconds > 0 ? 3 : 1 }}
            initial={reduceMotion ? false : { height: 0 }}
            animate={{ height: `${(week.seconds / max) * 100}%` }}
            transition={{ delay: index * 0.03, duration: 0.4 }}
          />
        ))}
      </div>
      {importing && (
        <p className="text-muted-foreground text-sm">
          {m.onboarding_done_importing()}
        </p>
      )}
    </div>
  );
}

function NextStep({ to, label }: { to: string; label: string }) {
  return (
    <Link
      to={to}
      className="bg-secondary hover:bg-accent flex min-h-12 items-center justify-between gap-3 rounded-xl px-4 text-sm font-medium"
    >
      {label}
      <ChevronRight className="text-muted-foreground size-4" />
    </Link>
  );
}

/**
 * To a coach whose team is larger than the free plan: where the limit is
 * and how Coach starts, before an athlete meets it. Nothing where no Coach
 * plan is sold, nor once the days without a charge are spent.
 */
function CoachPlanNote() {
  const { data: subscription } = useCurrentSubscription();
  const coaching = subscription?.coaching;
  if (
    purchaseChannel() !== 'stripe' ||
    !coaching?.plansAvailable ||
    coaching.trial.status !== 'available' ||
    subscription?.maxAthletes !== FREE_PLAN_MAX_ATHLETES
  ) {
    return null;
  }
  return (
    <p
      className="text-muted-foreground text-sm text-pretty"
      data-onboarding-coach-plan
    >
      {m.onboarding_done_coach_plan({
        free: FREE_PLAN_MAX_ATHLETES,
        days: COACH_TRIAL_DAYS,
      })}{' '}
      <Link
        to={coachPlansPath('onboarding_done')}
        className="text-primary font-medium underline-offset-2 hover:underline"
      >
        {m.coach_trial_see_plans()}
      </Link>
    </p>
  );
}

export function DoneStep({
  athlete,
  coach,
  coached,
  invited,
  team,
  athleteId,
  hasDevice,
  importing,
  race,
  onConnect,
}: {
  athlete: boolean;
  coach: boolean;
  /** The coach sent invitations a step ago: the next ones come second */
  invited: boolean;
  /** The coach said they follow more athletes than the free plan holds */
  team: boolean;
  /** Has a coach, who plans: the first thing to see is their sessions */
  coached: boolean;
  athleteId: number | undefined;
  hasDevice: boolean;
  importing: boolean;
  race: { name: string; date: string } | null;
  onConnect: () => void;
}) {
  const range = useMemo(() => lastWeeksRange(), []);
  const reduceMotion = useReducedMotion();
  const raceDate = race
    ? new Intl.DateTimeFormat(getLocale(), {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(`${race.date}T12:00:00Z`))
    : null;

  const inviteStep = {
    to: `${getPath(['dashboard', 'coach'])}?open=invite`,
    label: invited
      ? m.onboarding_done_todo_more_athletes()
      : m.coach_start_invite_title(),
  };
  const demoStep = {
    to: getPath(['dashboard', 'coach']),
    label: m.onboarding_done_todo_athletes(),
  };

  return (
    <>
      <motion.span
        aria-hidden
        className="bg-primary text-primary-foreground flex size-16 items-center justify-center rounded-full"
        initial={reduceMotion ? false : { scale: 0, rotate: -30 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 16 }}
      >
        <Check className="size-8" strokeWidth={3} />
      </motion.span>
      <StepHeader
        title={
          athlete
            ? m.onboarding_done_title_athlete()
            : m.onboarding_done_title_coach()
        }
      />
      {athlete && athleteId !== undefined && hasDevice && (
        <ImportedSummary
          athleteId={athleteId}
          range={range}
          importing={importing}
        />
      )}
      {race && (
        <div className="flex flex-col gap-1 rounded-xl border px-4 py-4">
          <span className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
            {m.onboarding_done_race()}
          </span>
          <span className="font-semibold">
            {race.name} · {raceDate}
          </span>
          <span className="text-muted-foreground text-sm">
            {m.onboarding_done_race_added()}
          </span>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <span className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          {m.onboarding_done_next()}
        </span>
        {athlete && !hasDevice && (
          <button
            type="button"
            onClick={onConnect}
            className="bg-secondary hover:bg-accent flex min-h-12 items-center justify-between gap-3 rounded-xl px-4 text-left text-sm font-medium"
          >
            {m.onboarding_done_todo_connect()}
            <ChevronRight className="text-muted-foreground size-4" />
          </button>
        )}
        {athlete && (
          <>
            <NextStep
              to={getPath(['dashboard', 'calendar', 'root'])}
              label={
                coached
                  ? m.onboarding_done_todo_coach_sessions()
                  : m.onboarding_done_todo_plan()
              }
            />
            <NextStep
              to={`${getPath(['dashboard', 'settings', 'root'])}?tab=training_zones`}
              label={m.onboarding_done_todo_zones()}
            />
          </>
        )}
        {coach &&
          (invited ? [demoStep, inviteStep] : [inviteStep, demoStep]).map(
            (step) => <NextStep key={step.to} {...step} />,
          )}
      </div>
      {coach && team && <CoachPlanNote />}
    </>
  );
}
