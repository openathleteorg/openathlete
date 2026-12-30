import { useSkipGettingStartedStepMutation } from '@/api/coach';
import { useInstanceInfoQuery } from '@/api/instance';
import { Button } from '@/components/ui/button';
import { useIsMobile } from '@/hooks/use-mobile';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { migrationPath } from '@/utils/coach-tool';
import { cn } from '@/utils/shadcn';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  FileInput,
  type LucideIcon,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import {
  CoachCurrentTool,
  CoachGettingStartedDto,
  GETTING_STARTED_INVITES,
  GettingStartedStep,
  gettingStartedStepDone,
} from '@openathlete/shared';

function StartCard({
  icon: Icon,
  title,
  description,
  action,
  featured = false,
  ...target
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action: string;
  featured?: boolean;
} & ({ to: string } | { onClick: () => void })) {
  const className = cn(
    'group flex h-full flex-col gap-4 rounded-2xl border bg-card p-5 text-left transition-all',
    'hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md',
    'focus-visible:ring-ring/50 outline-none focus-visible:ring-[3px]',
    'motion-reduce:transition-none motion-reduce:hover:translate-y-0',
    featured && 'border-primary/40 bg-primary/5',
  );
  const body: ReactNode = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          'flex size-11 items-center justify-center rounded-xl',
          featured
            ? 'bg-primary text-primary-foreground'
            : 'bg-primary/10 text-primary',
        )}
      >
        <Icon className="size-5" />
      </span>
      <span className="flex flex-1 flex-col gap-1.5">
        <span className="font-semibold text-balance">{title}</span>
        <span className="text-sm text-pretty text-muted-foreground">
          {description}
        </span>
      </span>
      <span className="flex items-center gap-1.5 text-sm font-medium text-primary">
        {action}
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
      </span>
    </>
  );
  return 'to' in target ? (
    <Link to={target.to} className={className}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={target.onClick} className={className}>
      {body}
    </button>
  );
}

/** A coach without athletes: three ways in, and what they risk (nothing) */
export function CoachStartCards({
  currentTool,
  onInvite,
  onHelp,
}: {
  currentTool: CoachCurrentTool | null;
  onInvite: () => void;
  onHelp: () => void;
}) {
  const { data: instance } = useInstanceInfoQuery();
  const withTeam = !!instance?.migrationHelp;
  return (
    <section className="flex flex-col gap-5" data-coach-empty>
      <div className="flex flex-col gap-1.5">
        <h2 className="text-xl font-semibold tracking-tight text-balance sm:text-2xl">
          {m.coach_start_title()}
        </h2>
        <p className="text-pretty text-muted-foreground">
          {m.coach_start_subtitle()}
        </p>
      </div>
      <div
        className={cn(
          'grid gap-3',
          withTeam ? 'md:grid-cols-3' : 'md:grid-cols-2',
        )}
      >
        <StartCard
          featured
          icon={UserPlus}
          title={m.coach_start_invite_title()}
          description={m.coach_start_invite_desc()}
          action={m.coach_start_invite_action()}
          onClick={onInvite}
        />
        <StartCard
          icon={FileInput}
          title={m.coach_start_import_title()}
          description={m.coach_start_import_desc()}
          action={m.coach_start_import_action()}
          to={migrationPath(currentTool, 'coach_dashboard')}
        />
        {withTeam && (
          <StartCard
            icon={Users}
            title={m.coach_start_help_title()}
            description={m.coach_start_help_desc()}
            action={m.coach_start_help_action()}
            onClick={onHelp}
          />
        )}
      </div>
      <p className="flex items-start gap-2 text-sm text-pretty text-muted-foreground">
        <ShieldCheck
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-primary"
        />
        {m.coach_start_guarantee()}
      </p>
    </section>
  );
}

interface Step {
  key: GettingStartedStep;
  done: boolean;
  label: string;
  hint: string;
  action: string;
  target: { to: string } | { onClick: () => void };
}

/** The first steps, until all are done: what is left, and where to do it */
export function CoachChecklist({
  steps,
  currentTool,
  firstAthleteId,
  demoAthlete,
  onInvite,
}: {
  steps: CoachGettingStartedDto;
  currentTool: CoachCurrentTool | null;
  /** Where planning starts: the first real athlete's calendar */
  firstAthleteId: number | undefined;
  /** Where a coach without athletes tries planning */
  demoAthlete: { athleteId: number; name: string } | undefined;
  onInvite: () => void;
}) {
  const posthog = usePostHog();
  const calendarOf = (athleteId: number) =>
    `${getPath(['dashboard', 'calendar'])}/${athleteId}`;
  // A watch belongs to a real athlete: without one, the step starts by
  // inviting. A week can be tried on the demo athlete.
  const real: Step['target'] =
    firstAthleteId === undefined
      ? { onClick: onInvite }
      : { to: calendarOf(firstAthleteId) };
  const onDemo = firstAthleteId === undefined && !!demoAthlete;
  const invited = Math.min(steps.invited, GETTING_STARTED_INVITES);
  const items: Step[] = [
    {
      key: 'invites',
      done: gettingStartedStepDone(steps, 'invites'),
      label: m.coach_checklist_invites(),
      hint: m.coach_checklist_invites_count({
        count: invited,
        total: GETTING_STARTED_INVITES,
      }),
      action: m.coach_start_invite_action(),
      target: { onClick: onInvite },
    },
    {
      key: 'workout',
      done: gettingStartedStepDone(steps, 'workout'),
      label: m.coach_checklist_workout(),
      // Why this step's button invites: it says so
      hint:
        'to' in real
          ? m.coach_checklist_workout_hint()
          : m.coach_checklist_workout_invite_hint(),
      action:
        'to' in real
          ? m.coach_checklist_plan_action()
          : m.coach_start_invite_action(),
      target: real,
    },
    {
      key: 'week',
      done: gettingStartedStepDone(steps, 'week'),
      label: m.coach_checklist_week(),
      hint: onDemo
        ? m.coach_checklist_week_demo_hint({ name: demoAthlete.name })
        : m.coach_checklist_week_hint(),
      action:
        onDemo || 'to' in real
          ? m.coach_checklist_plan_action()
          : m.coach_start_invite_action(),
      target: onDemo ? { to: calendarOf(demoAthlete.athleteId) } : real,
    },
    {
      key: 'library',
      done: gettingStartedStepDone(steps, 'library'),
      label: m.coach_checklist_library(),
      hint: m.coach_checklist_library_hint(),
      action: m.coach_start_import_action(),
      target: { to: migrationPath(currentTool, 'coach_checklist') },
    },
  ];
  const skip = useSkipGettingStartedStepMutation();
  const done = items.filter((item) => item.done).length;
  // The next step to take stands out; the others wait their turn
  const next = items.find((item) => !item.done)?.key;
  // On a phone the athletes come first: one step at a time, the rest folded
  const isMobile = useIsMobile();
  const foldable = isMobile && firstAthleteId !== undefined;
  const [unfolded, setUnfolded] = useState(false);
  const folded = foldable && !unfolded;

  return (
    <section
      className="rounded-2xl border bg-card p-5"
      aria-labelledby="coach-checklist-title"
      data-coach-checklist
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="coach-checklist-title" className="font-semibold">
          {m.coach_checklist_title()}
        </h2>
        <span className="text-sm text-muted-foreground tabular-nums">
          {m.coach_checklist_progress({ done, total: items.length })}
        </span>
        {foldable && (
          <button
            type="button"
            className="-my-3 -mr-3 flex size-11 shrink-0 items-center justify-center self-center rounded-full text-muted-foreground active:bg-accent"
            aria-expanded={unfolded}
            aria-label={m.coach_checklist_title()}
            onClick={() => setUnfolded(!unfolded)}
          >
            <ChevronDown
              className={cn(
                'size-5 transition-transform motion-reduce:transition-none',
                unfolded && 'rotate-180',
              )}
              aria-hidden
            />
          </button>
        )}
      </div>
      <div
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={items.length}
        aria-valuenow={done}
        aria-label={m.coach_checklist_title()}
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500 motion-reduce:transition-none"
          style={{ width: `${(done / items.length) * 100}%` }}
        />
      </div>
      <ol className={cn('flex flex-col', folded ? 'mt-2' : 'mt-4')}>
        {items.map((item, index) => {
          if (folded && item.key !== next) return null;
          const action = (
            <>
              {item.action}
              <ChevronRight className="size-4" />
            </>
          );
          return (
            <li
              key={item.key}
              data-step={item.key}
              data-done={item.done || undefined}
              className="flex min-h-14 items-center gap-3 border-t py-2.5 first:border-t-0"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                  item.done
                    ? 'bg-primary text-primary-foreground'
                    : item.key === next
                      ? 'border-2 border-primary text-primary'
                      : 'border text-muted-foreground',
                )}
              >
                {item.done ? <Check className="size-4" /> : index + 1}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span
                  className={cn(
                    'text-sm font-medium',
                    item.done && 'text-muted-foreground line-through',
                  )}
                >
                  {item.label}
                  {item.done && (
                    <span className="sr-only">
                      {' '}
                      ({m.coach_checklist_done()})
                    </span>
                  )}
                </span>
                {!item.done && (
                  <span className="text-xs text-pretty text-muted-foreground">
                    {item.hint}
                  </span>
                )}
                {!item.done && (
                  // Not every coach needs every step: no watch, no old tool
                  <button
                    type="button"
                    className="self-start text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50 max-md:min-h-11"
                    disabled={skip.isPending}
                    aria-label={m.coach_checklist_skip_label({
                      step: item.label,
                    })}
                    onClick={() =>
                      skip.mutate(item.key, {
                        onError: () =>
                          toast.error(m.coach_checklist_skip_failed()),
                      })
                    }
                    data-skip-step
                  >
                    {m.coach_checklist_skip()}
                  </button>
                )}
              </span>
              {!item.done && (
                <Button
                  asChild={'to' in item.target}
                  variant={item.key === next ? 'default' : 'ghost'}
                  size="sm"
                  className="shrink-0 max-md:h-11"
                  onClick={() => {
                    posthog?.capture(
                      AnalyticsEvent.coach_checklist_step_clicked,
                      {
                        step: item.key,
                        on_demo: onDemo && item.key === 'week',
                      },
                    );
                    if ('onClick' in item.target) item.target.onClick();
                  }}
                >
                  {'to' in item.target ? (
                    <Link to={item.target.to}>{action}</Link>
                  ) : (
                    action
                  )}
                </Button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
