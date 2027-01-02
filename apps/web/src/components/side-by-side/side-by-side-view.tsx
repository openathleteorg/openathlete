import { useGetMyCoachedAthletesQuery } from '@/api/athlete';
import { useGetMyCyclesQuery } from '@/api/cycle';
import { useGetMyEventsQuery } from '@/api/event';
import { CalendarContext } from '@/components/calendar/contexts/calendar-context';
import { CalendarContextType } from '@/components/calendar/types/calendar-context';
import {
  formatCompactDuration,
  summarizeWeek,
} from '@/components/calendar/utils/week-summary';
import { useCoachedAthletes } from '@/components/clubs/use-coached-athletes';
import { LockedPanel } from '@/components/supporter-perks/locks';
import { Button } from '@/components/ui/button';
import { PageTitle } from '@/components/ui/page-title';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAppBar } from '@/hooks/use-app-bar';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  addWeeks,
  endOfDay,
  isToday,
  isValid,
  isWithinInterval,
  parseISO,
  startOfWeek,
} from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  Fragment,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useSearchParams } from 'react-router-dom';

import { Cycle, Event, Feature } from '@openathlete/shared';

import {
  BOARD_WEEKS,
  boardWeeks,
  dayKey,
  eventsByDay,
  pickPair,
  unavailableOn,
} from './board';
import { BoardDay } from './board-day';
import { BoardAction, BoardDialogs } from './board-dialogs';
import { BoardSessionGhost } from './board-session';
import { useBoardDrop } from './use-board-drop';
import { useSideBySideAccess } from './use-side-by-side-access';

const NO_EVENTS: Event[] = [];
const NO_CYCLES: Cycle[] = [];
const WEEK = { weekStartsOn: 1 } as const;
const COLUMNS =
  'grid grid-cols-[3rem_minmax(0,1fr)_minmax(0,1fr)] md:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)]';

const idOf = (value: string | null) => (value ? Number(value) : null);

/** Drags a session of the board, and moves it where it is dropped */
function BoardDnd({ children }: { children: ReactNode }) {
  const [dragged, setDragged] = useState<Event | null>(null);
  const drop = useBoardDrop();
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // A short press: a finger must still be able to scroll the page
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 6 },
    }),
  );
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={({ active }) =>
        setDragged((active.data.current?.event as Event) ?? null)
      }
      onDragCancel={() => setDragged(null)}
      onDragEnd={(event) => {
        setDragged(null);
        void drop(event);
      }}
    >
      {children}
      <DragOverlay dropAnimation={null}>
        {dragged && <BoardSessionGhost event={dragged} />}
      </DragOverlay>
    </DndContext>
  );
}

/**
 * The plans of two athletes next to each other, day against day. The pair and
 * the weeks are in the address: a coach can keep the ones they often align.
 */
export function SideBySideView() {
  const [params, setParams] = useSearchParams();
  const { isPending: athletesPending } = useGetMyCoachedAthletesQuery();
  const athletes = useCoachedAthletes();
  const access = useSideBySideAccess();
  const [left, right] = pickPair(
    athletes
      .map(({ athleteId }) => athleteId)
      .sort((a, b) => +(b === access.firstId) - +(a === access.firstId)),
    idOf(params.get('left')),
    idOf(params.get('right')),
  );
  const leftLocked = access.isLocked(left);
  const rightLocked = access.isLocked(right);
  const requested = parseISO(params.get('week') ?? '');
  const mondayKey = dayKey(
    startOfWeek(isValid(requested) ? requested : new Date(), WEEK),
  );
  const count =
    BOARD_WEEKS.find((weeks) => String(weeks) === params.get('weeks')) ?? 1;
  const update = (changes: Record<string, string>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes))
          next.set(key, value);
        return next;
      },
      { replace: true },
    );

  const { weeks, from, to } = useMemo(() => {
    const weeks = boardWeeks(parseISO(mondayKey), count);
    return { weeks, from: weeks[0][0], to: endOfDay(weeks[count - 1][6]) };
  }, [mondayKey, count]);

  const leftQuery = useGetMyEventsQuery(true, left, from, to, {
    calendarSummary: true,
    // Without an athlete the query would return the whole squad
    enabled: !leftLocked && left !== undefined,
  });
  const rightQuery = useGetMyEventsQuery(true, right, from, to, {
    calendarSummary: true,
    enabled: !rightLocked && right !== undefined,
  });
  const leftCyclesQuery = useGetMyCyclesQuery(undefined, left, {
    enabled: !leftLocked && left !== undefined,
  });
  const rightCyclesQuery = useGetMyCyclesQuery(undefined, right, {
    enabled: !rightLocked && right !== undefined,
  });
  // The calendar refetches on arrival too: events change from other pages
  const { refetch: refetchLeft } = leftQuery;
  const { refetch: refetchRight } = rightQuery;
  useEffect(() => {
    if (!leftLocked && left !== undefined) void refetchLeft();
  }, [leftLocked, left, from, to, refetchLeft]);
  useEffect(() => {
    if (!rightLocked && right !== undefined) void refetchRight();
  }, [rightLocked, right, from, to, refetchRight]);

  // Periods too: the athlete may have fallen ill since
  const { refetch: refetchLeftCycles } = leftCyclesQuery;
  const { refetch: refetchRightCycles } = rightCyclesQuery;
  useEffect(() => {
    if (!leftLocked && left !== undefined) void refetchLeftCycles();
  }, [leftLocked, left, refetchLeftCycles]);
  useEffect(() => {
    if (!rightLocked && right !== undefined) void refetchRightCycles();
  }, [rightLocked, right, refetchRightCycles]);

  const leftEvents = leftQuery.data ?? NO_EVENTS;
  const rightEvents = rightQuery.data ?? NO_EVENTS;
  const leftCycles = leftCyclesQuery.data ?? NO_CYCLES;
  const rightCycles = rightCyclesQuery.data ?? NO_CYCLES;
  const leftDays = useMemo(() => eventsByDay(leftEvents), [leftEvents]);
  const rightDays = useMemo(() => eventsByDay(rightEvents), [rightEvents]);
  const nameOf = (id?: number) =>
    athletes.find(({ athleteId }) => athleteId === id)?.name ?? '';

  const [action, setAction] = useState<BoardAction | null>(null);
  const openEvent = useCallback(
    (eventId: number) =>
      setAction((current) => current && { ...current, kind: 'open', eventId }),
    [],
  );
  // Moving a session reads the periods from the calendar it is in
  const calendar = useMemo(
    () => ({ cycles: [...leftCycles, ...rightCycles] }) as CalendarContextType,
    [leftCycles, rightCycles],
  );

  const appBar = useMemo(
    () => ({ title: m.side_by_side_title(), back: true }),
    [],
  );
  useAppBar(appBar);

  const locale = getDateLocale(getLocale());
  const range = [from, to]
    .map((date) =>
      date.toLocaleDateString(locale, {
        day: 'numeric',
        month: 'short',
        ...(date === to && { year: 'numeric' }),
      }),
    )
    .join(' – ');

  if (athletesPending) return <Skeleton className="m-4 h-96 rounded-xl" />;

  if (left === undefined || right === undefined) {
    return (
      <div className="p-4 md:p-6">
        <PageTitle desktopOnly>{m.side_by_side_title()}</PageTitle>
        <p className="mt-4 text-muted-foreground" data-board-empty>
          {m.side_by_side_need_two()}
        </p>
      </div>
    );
  }

  const columns = [
    {
      athlete: { athleteId: left, name: nameOf(left) },
      other: right,
      param: 'left',
      label: m.side_by_side_first(),
      events: leftEvents,
      days: leftDays,
      cycles: leftCycles,
      locked: leftLocked,
    },
    {
      athlete: { athleteId: right, name: nameOf(right) },
      other: left,
      param: 'right',
      label: m.side_by_side_second(),
      events: rightEvents,
      days: rightDays,
      cycles: rightCycles,
      locked: rightLocked,
    },
  ];

  return (
    <div
      className="flex w-full flex-col gap-4 p-4 md:h-[calc(100svh-1rem)] md:p-6"
      data-side-by-side
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <PageTitle desktopOnly>{m.side_by_side_title()}</PageTitle>
          <p className="text-sm text-muted-foreground">
            {m.side_by_side_hint()}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className="max-md:size-11"
            aria-label={m.calendar_previous_week()}
            onClick={() =>
              update({ week: dayKey(addWeeks(parseISO(mondayKey), -1)) })
            }
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span
            className="min-w-36 text-center text-sm font-medium tabular-nums"
            data-board-range
          >
            {range}
          </span>
          <Button
            variant="outline"
            size="icon"
            className="max-md:size-11"
            aria-label={m.calendar_next_week()}
            onClick={() =>
              update({ week: dayKey(addWeeks(parseISO(mondayKey), 1)) })
            }
          >
            <ChevronRight className="size-4" />
          </Button>
          <Button
            variant="outline"
            className="max-md:h-11"
            onClick={() => update({ week: dayKey(new Date()) })}
          >
            {m.nav_tab_today()}
          </Button>
          <Select
            value={String(count)}
            onValueChange={(weeks) => update({ weeks })}
          >
            <SelectTrigger
              className="max-md:h-11!"
              aria-label={m.side_by_side_period()}
              data-board-weeks
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BOARD_WEEKS.map((weeks) => (
                <SelectItem key={weeks} value={String(weeks)}>
                  {weeks === 1
                    ? m.side_by_side_one_week()
                    : m.side_by_side_weeks({ count: weeks })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <CalendarContext.Provider value={calendar}>
        <BoardDnd>
          {/* The board scrolls, not the page: over several weeks the names of
            the athletes stay above their columns */}
          <div className="overflow-y-auto rounded-xl border bg-card max-md:max-h-[75svh] md:min-h-0">
            <div
              className={cn(
                COLUMNS,
                'sticky top-0 z-20 rounded-t-xl border-b bg-card',
              )}
            >
              <span />
              {columns.map(({ athlete, other, param, label }) => (
                <div key={param} className="min-w-0 border-l p-2">
                  <Select
                    value={String(athlete.athleteId)}
                    // The address keeps both, or the other side could change
                    onValueChange={(id) =>
                      update({
                        left: String(left),
                        right: String(right),
                        [param]: id,
                      })
                    }
                  >
                    <SelectTrigger
                      className="w-full font-medium max-md:h-11! *:data-[slot=select-value]:block! *:data-[slot=select-value]:truncate"
                      aria-label={label}
                      data-board-athlete={param}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {athletes.map(({ athleteId, name }) => (
                        <SelectItem
                          key={athleteId}
                          value={String(athleteId)}
                          disabled={athleteId === other}
                        >
                          {name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>

            {(leftLocked || rightLocked) && (
              <LockedPanel
                feature={Feature.COACH_SIDE_BY_SIDE}
                place="side_by_side"
                className="m-4"
              />
            )}
            {!(leftLocked && rightLocked) &&
              weeks.map((days) => (
                <Fragment key={dayKey(days[0])}>
                  <div
                    className={cn(COLUMNS, 'border-b bg-muted/50 text-xs')}
                    data-board-totals
                  >
                    <span />
                    {columns.map(({ param, events, locked }) => {
                      if (locked)
                        return <span key={param} className="border-l" />;
                      const { duration } = summarizeWeek(
                        events.filter(({ startDate }) =>
                          isWithinInterval(startDate, {
                            start: days[0],
                            end: endOfDay(days[6]),
                          }),
                        ),
                      );
                      return (
                        <span
                          key={param}
                          className="border-l px-3 py-1.5 text-muted-foreground tabular-nums"
                        >
                          {m.side_by_side_planned({
                            duration: formatCompactDuration(duration.planned),
                          })}
                        </span>
                      );
                    })}
                  </div>
                  {days.map((day) => (
                    <div
                      key={dayKey(day)}
                      className={cn(
                        COLUMNS,
                        'min-h-14 border-b last:border-b-0',
                      )}
                    >
                      <div
                        className={cn(
                          'flex flex-col px-2 py-2 text-xs text-muted-foreground md:px-3',
                          isToday(day) && 'font-semibold text-primary',
                        )}
                      >
                        <span>
                          {day.toLocaleDateString(locale, { weekday: 'short' })}
                        </span>
                        <span className="tabular-nums">
                          {day.toLocaleDateString(locale, {
                            day: 'numeric',
                            month: 'numeric',
                          })}
                        </span>
                      </div>
                      {columns.map(
                        ({ param, athlete, days: byDay, cycles, locked }) =>
                          locked ? (
                            <div key={param} className="border-l bg-muted/30" />
                          ) : (
                            <BoardDay
                              key={param}
                              athlete={athlete}
                              day={day}
                              events={byDay.get(dayKey(day)) ?? NO_EVENTS}
                              periods={unavailableOn(cycles, dayKey(day))}
                              onAction={setAction}
                            />
                          ),
                      )}
                    </div>
                  ))}
                </Fragment>
              ))}
          </div>
        </BoardDnd>
      </CalendarContext.Provider>

      {action && (
        <BoardDialogs
          action={action}
          events={action.athleteId === left ? leftEvents : rightEvents}
          cycles={action.athleteId === left ? leftCycles : rightCycles}
          onOpen={openEvent}
          onClose={() => setAction(null)}
        />
      )}
    </div>
  );
}
