import { useMediaQuery } from '@/hooks/use-media-query';
import { useIsMobile } from '@/hooks/use-mobile';
import { useSwipeStep } from '@/hooks/use-swipe-step';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { useDndMonitor } from '@dnd-kit/core';
import { addDays, format, getISOWeek, isToday } from 'date-fns';

import { EVENT_TYPE } from '@openathlete/shared';

import { Loader } from '../ui/loader';
import { Skeleton } from '../ui/skeleton';
import { CalendarDay } from './calendar-day';
import { CalendarDayWellness } from './calendar-day-wellness';
import { CalendarMobileDay } from './calendar-mobile-day';
import { CalendarWeekActions } from './calendar-week-actions';
import { CalendarWeekSummary } from './calendar-week-summary';
import { useCalendarContext } from './hooks/use-calendar-context';
import { calculateCyclesForDay } from './utils/cycle-day-layout';
import { formatDayTotal } from './utils/day-total';
import { weekHasAny } from './utils/week-has-any';
import { summarizeWeek } from './utils/week-summary';

/** Reuses calendar day interactions and the existing planned/actual summary. */
export function CalendarWeekView({
  isLoading = false,
  onPlanDay,
}: {
  isLoading?: boolean;
  /** On a phone, the plus of an empty day */
  onPlanDay?: (day: Date) => void;
}) {
  const units = useUnits();
  const {
    displayedWeeks,
    weekStart,
    events,
    cycles,
    cycleResize,
    allowCreate,
    nextWeek,
    prevWeek,
    display,
    dailyForm,
    acRatioShown,
    weatherByDate,
    menstrualByDate,
    logMenstrualDay,
  } = useCalendarContext();
  const isMobile = useIsMobile();
  // On phones, a sideways swipe on the days steps a week, as the arrows of
  // the header do
  const swipe = useSwipeStep<HTMLDivElement>({
    enabled: isMobile,
    onStep: (direction) => (direction > 0 ? nextWeek() : prevWeek()),
  });
  // Carrying a session sideways is not a swipe to another week
  useDndMonitor({ onDragStart: () => swipe.onTouchCancel?.() });
  const days = displayedWeeks[0] ?? [];
  const end = addDays(weekStart, 7);
  const weekEvents = events.filter(
    (event) => event.startDate >= weekStart && event.startDate < end,
  );
  const displayedCycles = cycles.map((cycle) =>
    cycleResize?.cycleId === cycle.cycleId
      ? {
          ...cycle,
          startDate: cycleResize.currentStart,
          endDate: cycleResize.currentEnd,
        }
      : cycle,
  );
  const sameDay = (event: (typeof events)[number], day: Date) =>
    event.startDate.toDateString() === day.toDateString();
  const locale = getLocale();
  // Tailwind's xl: room for the summary beside the days. Rendered once,
  // not hidden by CSS, so its actions exist once.
  const sideSummary = useMediaQuery('(min-width: 1280px)');

  const shownOn = (day: Date) =>
    weekEvents.filter(
      (event) =>
        sameDay(event, day) &&
        !(
          (event.type === EVENT_TYPE.TRAINING ||
            event.type === EVENT_TYPE.COMPETITION) &&
          event.relatedActivity
        ),
    );

  return (
    <div
      {...swipe}
      data-calendar-week
      className="space-y-3 pb-24 md:pb-0"
      aria-busy={isLoading}
    >
      {isMobile ? (
        <div>
          {days.map((day) =>
            isLoading ? (
              <div
                key={day.toISOString()}
                data-calendar-day={format(day, 'yyyy-MM-dd')}
                className="border-b border-border/60 px-4 py-2.5"
              >
                <Skeleton className="h-16 rounded-xl" />
              </div>
            ) : (
              <CalendarMobileDay
                key={day.toISOString()}
                day={day}
                events={shownOn(day)}
                cycleSegments={calculateCyclesForDay(displayedCycles, day)}
                isToday={isToday(day)}
                isSelected={false}
                menstrual={menstrualByDate[format(day, 'yyyy-MM-dd')]}
                onOpenMenstrual={logMenstrualDay}
                onPlan={allowCreate ? onPlanDay : undefined}
                footer={
                  (display.wellness || acRatioShown) && (
                    <CalendarDayWellness
                      form={dailyForm[format(day, 'yyyy-MM-dd')]}
                      measurements={display.wellness}
                      acRatio={acRatioShown}
                    />
                  )
                }
              />
            ),
          )}
        </div>
      ) : (
        /* The summary sits beside the days once there is room for both */
        <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_11rem] xl:rounded-lg xl:border xl:shadow-sm">
          <div className="relative">
            <div className="grid grid-cols-1 md:grid-cols-7 rounded-lg border shadow-sm xl:rounded-none xl:border-0 xl:shadow-none">
              {days.map((day) => (
                <CalendarDay
                  key={day.toISOString()}
                  day={day}
                  variant="week"
                  total={formatDayTotal(
                    summarizeWeek(
                      weekEvents.filter((event) => sameDay(event, day)),
                    ),
                    locale,
                    units.unitSystem,
                  )}
                  events={shownOn(day)}
                  cycleSegments={calculateCyclesForDay(displayedCycles, day)}
                  weatherReserved={weekHasAny(days, weatherByDate)}
                  menstrualReserved={weekHasAny(days, menstrualByDate)}
                />
              ))}
            </div>
            {isLoading && (
              <div className="absolute inset-0 flex items-center justify-center bg-background/50">
                <Loader />
                <span className="sr-only">{m.loading()}</span>
              </div>
            )}
          </div>
          {sideSummary && (
            <aside
              className="border-l"
              aria-label={m.calendar_week_summary_heading()}
            >
              <CalendarWeekSummary
                withActions
                events={weekEvents}
                week={days}
              />
            </aside>
          )}
        </div>
      )}
      {!sideSummary && (
        <section className="rounded-(--card-radius) border p-2 max-md:mx-4">
          <div className="flex items-center justify-between gap-2 px-2">
            <h2 className="text-sm font-semibold">
              {m.training_plans_week({ number: getISOWeek(weekStart) })}
              <span className="font-normal text-muted-foreground">
                {' · '}
                {m.calendar_week_summary_heading()}
              </span>
            </h2>
            {allowCreate && (
              <CalendarWeekActions weekStart={weekStart} events={weekEvents} />
            )}
          </div>
          <CalendarWeekSummary events={weekEvents} week={days} />
        </section>
      )}
    </div>
  );
}
