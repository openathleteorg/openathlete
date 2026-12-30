import { StrengthCardSummary } from '@/components/calendar/strength-card-summary';
import {
  type PlannedEvent,
  isMarkedDone,
} from '@/components/calendar/utils/compliance';
import {
  formatCompactDuration,
  formatCompactKilometers,
} from '@/components/calendar/utils/week-summary';
import { WorkoutMiniProfile } from '@/components/calendar/workout-mini-profile';
import { MarkDoneDialog } from '@/components/event-details/mark-done-dialog';
import { canPlay } from '@/components/player/can-play';
import { SportIcon } from '@/components/sport-icon/sport-icon';
import { isStrengthSport } from '@/components/strength/strength-sports';
import { Button } from '@/components/ui/button';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getPath, playerPath } from '@/routes/paths';
import { cn } from '@/utils/shadcn';
import { ArrowRight, Check, Play } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import {
  EVENT_TYPE,
  type WorkoutStepDto,
  normalizeWorkoutForCreate,
} from '@openathlete/shared';

/** Today's session, before anything else: what it is, and how to start it. */
export function SessionHero({ event }: { event: PlannedEvent }) {
  const units = useUnits();
  const [markingDone, setMarkingDone] = useState(false);
  const training = event.type === EVENT_TYPE.TRAINING ? event : undefined;
  const steps = useMemo(
    () =>
      training?.workout
        ? normalizeWorkoutForCreate({
            steps: training.workout
              .steps as unknown as Partial<WorkoutStepDto>[],
          }).steps
        : [],
    [training],
  );
  const strength = training && isStrengthSport(training.sport);
  const playable = canPlay(steps);
  const done = isMarkedDone(event);
  const href = `${getPath(['dashboard', 'calendar'])}?event=${event.eventId}`;
  const race = event.type === EVENT_TYPE.COMPETITION;
  const facts = [
    // A race without a set time is stored at midnight
    race &&
      event.startDate.getHours() > 0 && {
        label: m.today_race_start(),
        value: event.startDate.toLocaleTimeString(getLocale(), {
          hour: '2-digit',
          minute: '2-digit',
        }),
      },
    event.goalDuration && {
      label: m.duration(),
      value: formatCompactDuration(event.goalDuration),
    },
    event.goalDistance && {
      label: m.distance(),
      value: `${formatCompactKilometers(event.goalDistance, getLocale(), units.unitSystem)} ${units.distanceUnit}`,
    },
    training?.estimatedLoad && {
      label: m.today_load(),
      value: String(Math.round(training.estimatedLoad)),
    },
  ].filter((fact) => !!fact);

  return (
    <article
      className={cn(
        'relative overflow-hidden rounded-3xl',
        race
          ? 'bg-linear-to-br from-orange-700 to-rose-700 text-white'
          : 'bg-primary text-primary-foreground dark:border dark:bg-card dark:text-card-foreground',
      )}
      data-race-day={race || undefined}
      data-today-hero={event.eventId}
    >
      {training && (
        <MarkDoneDialog
          event={training}
          open={markingDone}
          onClose={() => setMarkingDone(false)}
        />
      )}
      <Link
        to={href}
        data-today-event={event.eventId}
        className="block p-5 pb-4 active:opacity-80"
      >
        <span className="flex items-center gap-2 text-sm font-medium opacity-75">
          <SportIcon sport={event.sport} className="size-4 invert" decorative />
          {race ? m.today_race_day() : m.today_session()}
        </span>
        <span className="mt-1.5 line-clamp-2 block text-2xl leading-tight font-semibold tracking-tight text-balance">
          {event.name}
        </span>
        {strength ? (
          <span className="mt-2 block [&_*]:text-sm [&_*]:text-inherit">
            <StrengthCardSummary steps={training.workout?.steps ?? []} />
          </span>
        ) : (
          // A steady session has no shape to show
          (steps.length > 1 || !!steps[0]?.repeatBlock) && (
            // The hairlines between steps take the card's own colour
            <span className="mt-4 block [--background:var(--primary)] dark:[--background:var(--card)]">
              <WorkoutMiniProfile
                steps={steps}
                sport={event.sport}
                athleteId={event.athleteId}
                className="h-16"
              />
            </span>
          )
        )}
        {facts.length > 0 && (
          <span className="mt-4 flex gap-6">
            {facts.map((fact) => (
              <span key={fact.label} className="min-w-0">
                <span className="block text-xl leading-tight font-semibold tabular-nums">
                  {fact.value}
                </span>
                <span className="block truncate text-xs opacity-70">
                  {fact.label}
                </span>
              </span>
            ))}
          </span>
        )}
        {race && (
          <span className="mt-4 block font-medium">{m.today_race_wish()}</span>
        )}
        {event.description && (
          <span className="mt-3 line-clamp-2 block text-sm whitespace-pre-line opacity-80">
            {event.description}
          </span>
        )}
      </Link>
      <div className="flex gap-2 px-5 pb-5">
        <Button
          asChild
          className="flex-1 bg-background text-foreground hover:bg-background/90 dark:bg-primary dark:text-primary-foreground"
        >
          {playable ? (
            <Link to={playerPath(event.eventId)} data-hero-play>
              <Play />
              {m.player_launch()}
            </Link>
          ) : (
            <Link to={href}>
              {m.today_open_session()}
              <ArrowRight />
            </Link>
          )}
        </Button>
        {training && !done && (
          <Button
            variant="ghost"
            className="flex-1 bg-primary-foreground/12 text-inherit hover:bg-primary-foreground/20 hover:text-inherit dark:bg-secondary"
            onClick={() => setMarkingDone(true)}
            data-hero-mark-done
          >
            <Check />
            {m.today_mark_done()}
          </Button>
        )}
      </div>
    </article>
  );
}
