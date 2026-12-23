import { useGetMyCoachedAthletesQuery } from '@/api/athlete';
import { useGetMyEventsQuery } from '@/api/event';
import { SportIcon } from '@/components/sport-icon/sport-icon';
import { Button } from '@/components/ui/button';
import { PersonAvatar } from '@/components/ui/person-avatar';
import { Skeleton } from '@/components/ui/skeleton';
import { useAppBar } from '@/hooks/use-app-bar';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getPath } from '@/routes/paths';
import { getDateFnsLocale, localizeDatePattern } from '@/utils/locales';
import { endOfWeek, format, isToday, startOfWeek } from 'date-fns';
import { BookOpen, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { type Event } from '@openathlete/shared';

import { CompetitionPriorityBadge } from './competition-priority-badge';
import { ComplianceBadge } from './compliance-badge';
import { useTemplateLibrarySidebar } from './contexts/template-library-sidebar-context';
import { teamDay } from './team-day';
import { getCompliance, isPlannedEvent } from './utils/compliance';
import { formatCompactDuration } from './utils/week-summary';
import { WeekStrip } from './week-strip';

const NO_EVENTS: Event[] = [];
const WEEK = { weekStartsOn: 1 } as const;

function TeamSession({ event, name }: { event: Event; name: string }) {
  const planned = isPlannedEvent(event) ? event : undefined;
  const duration =
    planned?.goalDuration ??
    ('movingTime' in event ? event.movingTime : undefined);
  return (
    <Link
      to={`${getPath(['dashboard', 'calendar'])}/${event.athleteId}?event=${event.eventId}`}
      className="flex min-h-16 items-center gap-3 px-4 py-2 active:bg-accent"
      data-team-session={event.eventId}
    >
      <PersonAvatar name={name} seed={event.athleteId ?? 0} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{name}</span>
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {'sport' in event && event.sport && (
            <SportIcon sport={event.sport} decorative />
          )}
          {'priority' in event && (
            <CompetitionPriorityBadge priority={event.priority} />
          )}
          <span className="truncate">{event.name}</span>
          {!!duration && (
            <span className="shrink-0 tabular-nums">
              · {formatCompactDuration(duration)}
            </span>
          )}
        </span>
        {planned && (
          <ComplianceBadge
            compliance={getCompliance(planned)}
            className="mt-0.5"
          />
        )}
      </span>
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground"
        aria-hidden
      />
    </Link>
  );
}

/** Every athlete of a coach, one day at a time: who does what, who rests. */
export function TeamCalendar() {
  const [day, setDay] = useState(() => new Date());
  const [showFree, setShowFree] = useState(false);
  const monday = startOfWeek(day, WEEK);
  const { data: athletes } = useGetMyCoachedAthletesQuery();
  const { data: events, isPending } = useGetMyEventsQuery(
    true,
    undefined,
    monday,
    endOfWeek(day, WEEK),
    { calendarSummary: true },
  );
  const names = useMemo(
    () =>
      new Map(
        (athletes ?? [])
          .map((athlete): [number, string] => [
            athlete.athleteId,
            [athlete.user?.firstName, athlete.user?.lastName]
              .filter(Boolean)
              .join(' ') || m.athlete(),
          ])
          .sort((a, b) => a[1].localeCompare(b[1], getLocale())),
      ),
    [athletes],
  );
  const team = teamDay(events ?? NO_EVENTS, [...names.keys()], day);
  const locale = getDateFnsLocale(getLocale());
  const title = format(day, 'LLLL yyyy', { locale });
  const onToday = isToday(day);
  const { setOpen: openLibrary } = useTemplateLibrarySidebar();
  const appBar = useMemo(
    () => ({
      titleContent: (
        <h1 className="truncate pl-1 text-[1.0625rem] font-semibold tracking-tight capitalize">
          {title}
        </h1>
      ),
      trailing: (
        <>
          {!onToday && (
            <Button
              variant="ghost"
              className="h-11 rounded-full px-3 text-sm"
              onClick={() => setDay(new Date())}
            >
              {m.nav_tab_today()}
            </Button>
          )}
          {/* Where a session is planned for a whole group */}
          <Button
            variant="ghost"
            size="icon"
            className="size-11 shrink-0 rounded-full"
            aria-label={m.template_library()}
            onClick={() => openLibrary(true)}
            data-calendar-template-library
          >
            <BookOpen className="size-5" />
          </Button>
        </>
      ),
    }),
    [title, onToday, openLibrary],
  );
  useAppBar(appBar);

  return (
    <div data-team-calendar>
      <WeekStrip
        events={events ?? NO_EVENTS}
        selectedDay={day}
        onSelectDay={setDay}
        weekOnly
      />
      <div className="space-y-3 p-4 pt-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-semibold first-letter:uppercase">
            {format(day, localizeDatePattern('EEEE d MMMM', getLocale()), {
              locale,
            })}
          </h2>
          {team.planned > 0 && (
            <span className="text-sm tabular-nums text-muted-foreground">
              {m.team_day_done({ done: team.done, planned: team.planned })}
            </span>
          )}
        </div>
        {isPending || !athletes ? (
          Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-16 rounded-2xl" />
          ))
        ) : (
          <>
            {team.sessions.length > 0 && (
              <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border bg-card">
                {team.sessions.map((event) => (
                  <TeamSession
                    key={event.eventId}
                    event={event}
                    name={names.get(event.athleteId ?? 0) ?? ''}
                  />
                ))}
              </div>
            )}
            {team.free.length > 0 && (
              <section className="overflow-hidden rounded-2xl border bg-card">
                <button
                  type="button"
                  className="flex min-h-14 w-full items-center gap-3 px-4 text-left text-sm font-medium active:bg-accent"
                  aria-expanded={showFree}
                  onClick={() => setShowFree(!showFree)}
                  data-team-free
                >
                  <span className="flex-1">
                    {m.team_day_free({ count: team.free.length })}
                  </span>
                  <span className="flex -space-x-2" aria-hidden>
                    {team.free.slice(0, 4).map((id) => (
                      <PersonAvatar
                        key={id}
                        name={names.get(id) ?? ''}
                        seed={id}
                        className="size-7 border-2 border-card bg-card text-2xs"
                      />
                    ))}
                  </span>
                  <ChevronDown
                    className={`size-4 text-muted-foreground transition-transform motion-reduce:transition-none ${showFree ? 'rotate-180' : ''}`}
                    aria-hidden
                  />
                </button>
                {showFree &&
                  team.free.map((id) => (
                    <Link
                      key={id}
                      to={`${getPath(['dashboard', 'calendar'])}/${id}`}
                      className="flex min-h-14 items-center gap-3 border-t border-border/60 px-4 active:bg-accent"
                    >
                      <PersonAvatar
                        name={names.get(id) ?? ''}
                        seed={id}
                        className="size-9"
                      />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">
                        {names.get(id)}
                      </span>
                      <span className="flex items-center gap-1 text-sm text-primary">
                        <Plus className="size-4" aria-hidden />
                        {m.plan()}
                      </span>
                    </Link>
                  ))}
              </section>
            )}
            {names.size === 0 && (
              <p className="py-8 text-center text-sm text-pretty text-muted-foreground">
                {m.no_athletes_yet()}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
