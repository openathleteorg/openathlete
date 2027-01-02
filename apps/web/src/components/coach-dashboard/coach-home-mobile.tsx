import { useGetMyEventsQuery } from '@/api/event';
import { complianceDotClass } from '@/components/calendar/utils/compliance';
import { DemoBadge } from '@/components/coach/demo-athlete';
import { SupporterBadge } from '@/components/supporter-perks/supporter-badge';
import { type WeekDay, weekDays } from '@/components/today/week-days';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { MetricTile } from '@/components/ui/metric-tile';
import { PersonAvatar } from '@/components/ui/person-avatar';
import { UnreadBadge } from '@/components/ui/unread-badge';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { formatSigned } from '@/utils/number-format';
import { cn } from '@/utils/shadcn';
import { statusTextClass } from '@/utils/status-tone';
import { endOfWeek, startOfWeek } from 'date-fns';
import { CheckCircle2, ChevronDown, ChevronRight, Search } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { CoachDashboardAthleteRowDto, Event } from '@openathlete/shared';

import { LastActivity } from './coach-dashboard-cells';
import { alertText, formatSeconds } from './coach-dashboard-format';
import { rowsToWatch, summarizeGroup, watchTone } from './group-summary';

type Row = CoachDashboardAthleteRowDto;

/** Shown before "see all": what a coach can deal with in one go */
const QUEUE_LENGTH = 4;
/** Below this, everyone is a scroll away */
const SEARCH_FROM = 8;

const nameOf = (row: Row) =>
  `${row.firstName ?? ''} ${row.lastName ?? ''}`.trim() || row.email || '';

const summaryOf = (row: Row) =>
  `${getPath(['dashboard', 'summary'])}/${row.athleteId}`;

const TONE_DOT = {
  alert: 'bg-status-alert',
  watch: 'bg-status-watch',
  info: 'bg-status-info',
};

/** The state of the day as a dot on the athlete's picture */
function AthleteAvatar({ row }: { row: Row }) {
  const level = 'locked' in row.readiness ? null : row.readiness.level;
  return (
    <span className="relative shrink-0">
      <PersonAvatar name={nameOf(row)} seed={row.athleteId} />
      {level && level !== 'unknown' && (
        <span
          aria-hidden
          className={cn(
            'absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full border-2 border-background',
            level === 'ok' ? 'bg-status-ok' : TONE_DOT[level],
          )}
        />
      )}
    </span>
  );
}

/** Who needs the coach today, the most urgent first. */
function TodayQueue({ rows }: { rows: Row[] }) {
  const units = useUnits();
  const [all, setAll] = useState(false);
  const queue = rowsToWatch(rows);
  return (
    <section
      aria-labelledby="coach-queue-title"
      className="overflow-hidden rounded-2xl border bg-card"
      data-coach-watchlist
    >
      <h2
        id="coach-queue-title"
        className="flex items-center gap-2 px-4 pt-4 pb-1 font-semibold"
      >
        {m.coach_queue_title()}
        {queue.length > 0 && (
          <span className="rounded-full bg-secondary px-2 text-sm font-medium tabular-nums text-muted-foreground">
            {queue.length}
          </span>
        )}
      </h2>
      {queue.length === 0 ? (
        <p className="flex items-center gap-2 px-4 pt-1 pb-4 text-sm text-pretty text-muted-foreground">
          <CheckCircle2
            className="size-5 shrink-0 text-status-ok"
            aria-hidden
          />
          {m.coach_watch_none()}
        </p>
      ) : (
        <ul>
          {(all ? queue : queue.slice(0, QUEUE_LENGTH)).map((row) => {
            const tone = watchTone(row);
            const lines = [
              ...row.alerts.map((alert) => alertText(alert, units.unitSystem)),
              ...(row.unreadMessages > 0
                ? [m.coach_unread_messages({ count: row.unreadMessages })]
                : []),
            ];
            return (
              <li key={row.athleteId}>
                <Link
                  to={summaryOf(row)}
                  className="flex min-h-16 items-center gap-3 px-4 py-2 active:bg-accent"
                >
                  <AthleteAvatar row={row} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {nameOf(row)}
                    </span>
                    <span
                      className={cn(
                        'line-clamp-2 text-sm',
                        tone === 'alert' || tone === 'watch'
                          ? statusTextClass[tone]
                          : 'text-muted-foreground',
                      )}
                    >
                      {lines[0]}
                      {lines.length > 1 && (
                        <span className="text-muted-foreground">
                          {' '}
                          +{lines.length - 1}
                        </span>
                      )}
                    </span>
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {!all && queue.length > QUEUE_LENGTH && (
        <button
          type="button"
          className="flex min-h-12 w-full items-center justify-center gap-1 border-t text-sm font-medium text-primary active:bg-accent"
          onClick={() => setAll(true)}
        >
          {m.coach_queue_all({ count: queue.length })}
          <ChevronDown className="size-4" aria-hidden />
        </button>
      )}
    </section>
  );
}

function WeekDots({ days }: { days: WeekDay[] }) {
  return (
    <span className="flex shrink-0 gap-1" aria-hidden>
      {days.map(({ date, status }) => (
        <span
          key={date.getTime()}
          className={cn(
            'size-1.5 rounded-full',
            status ? complianceDotClass[status] : 'bg-secondary',
          )}
        />
      ))}
    </span>
  );
}

function AthleteRow({
  row,
  days,
  badge,
}: {
  row: Row;
  days: WeekDay[];
  badge: boolean;
}) {
  return (
    <Link
      to={summaryOf(row)}
      className="flex min-h-16 items-center gap-3 px-4 py-2 active:bg-accent"
      data-coach-row={nameOf(row)}
    >
      <AthleteAvatar row={row} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 font-medium">
          <span className="truncate">{nameOf(row)}</span>
          <SupporterBadge show={badge} />
          {row.demo && <DemoBadge />}
          {row.isNew && (
            <Badge data-new-athlete>{m.coach_new_athlete_badge()}</Badge>
          )}
        </span>
        <span className="mt-0.5 flex items-center gap-2 truncate">
          <WeekDots days={days} />
          <LastActivity row={row} />
        </span>
      </span>
      {row.unreadMessages > 0 && <UnreadBadge count={row.unreadMessages} />}
      <span className="shrink-0 text-right text-sm font-medium tabular-nums">
        {row.completedSessions}/{row.plannedSessions}
        <span className="sr-only"> {m.coach_column_sessions()}</span>
      </span>
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground"
        aria-hidden
      />
    </Link>
  );
}

/**
 * The coach's home on a phone: who needs them today, how the group does,
 * then a line per athlete.
 */
export function CoachHomeMobile({
  rows,
  groupRows,
  periodLabel,
  filters,
  badges,
}: {
  /** The athletes of the group, in the state of the day chosen */
  rows: Row[];
  groupRows: Row[];
  periodLabel: string;
  /** The states of the day, above the list they filter */
  filters: ReactNode;
  badges: Set<number>;
}) {
  const [search, setSearch] = useState('');
  const [now] = useState(() => new Date());
  const monday = startOfWeek(now, { weekStartsOn: 1 });
  const { data: events } = useGetMyEventsQuery(
    true,
    undefined,
    monday,
    endOfWeek(now, { weekStartsOn: 1 }),
  );
  const daysOf = useMemo(() => {
    const byAthlete = new Map<number, Event[]>();
    for (const event of events ?? []) {
      if (event.athleteId === null) continue;
      const list = byAthlete.get(event.athleteId);
      if (list) list.push(event);
      else byAthlete.set(event.athleteId, [event]);
    }
    return (athleteId: number) =>
      weekDays(
        byAthlete.get(athleteId) ?? [],
        startOfWeek(now, { weekStartsOn: 1 }),
        now,
      );
  }, [events, now]);
  const summary = summarizeGroup(groupRows);
  const wanted = search.trim().toLocaleLowerCase();
  const shown = wanted
    ? rows.filter((row) => nameOf(row).toLocaleLowerCase().includes(wanted))
    : rows;

  return (
    <>
      <TodayQueue rows={groupRows} />
      <section aria-label={periodLabel} data-group-summary>
        <div className="grid grid-cols-3 gap-2">
          <MetricTile
            label={m.coach_column_sessions()}
            value={`${summary.completedSessions}/${summary.plannedSessions}`}
            caption={periodLabel}
          />
          <MetricTile
            label={m.coach_column_volume()}
            value={formatSeconds(summary.completedTime)}
            caption={periodLabel}
          />
          <MetricTile
            label={m.coach_group_average_form()}
            value={
              summary.averageTsb === null
                ? '–'
                : formatSigned(summary.averageTsb)
            }
          />
        </div>
      </section>
      <section aria-label={m.athletes()} className="space-y-2">
        {rows.length >= SEARCH_FROM && (
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={m.coach_nav_search()}
              aria-label={m.coach_nav_search()}
              className="pl-9"
            />
          </div>
        )}
        {filters}
        <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border bg-card">
          {shown.map((row) => (
            <AthleteRow
              key={row.athleteId}
              row={row}
              days={daysOf(row.athleteId)}
              badge={!!row.userId && badges.has(row.userId)}
            />
          ))}
          {shown.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">
              {m.coach_nav_none()}
            </p>
          )}
        </div>
      </section>
    </>
  );
}
