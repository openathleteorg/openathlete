import { coachedAthleteId } from '@/components/mobile/app-navigation';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAppBar } from '@/hooks/use-app-bar';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { hapticTap } from '@/utils/haptics';
import { getDateFnsLocale, localizeDatePattern } from '@/utils/locales';
import { addDays, format, isToday } from 'date-fns';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';

import { BulkWorkoutSelectButton } from './bulk-workout-select-button';
import { CalendarGoToDate } from './calendar-go-to-date';
import { CalendarViewToggle } from './calendar-view-toggle';
import { ComplianceLegend } from './compliance-badge';
import { useTemplateLibrarySidebar } from './contexts/template-library-sidebar-context';
import { useCalendarContext } from './hooks/use-calendar-context';
import { WeekStrip } from './week-strip';

interface P {
  selectedDay: Date;
  onSelectDay: (day: Date) => void;
  /** Filters and display choices, shared with the desktop toolbar */
  options: ReactNode;
}

/**
 * The week on screen, with arrows to step a week back or forward. A swipe on
 * the days does the same (CalendarWeekView).
 */
function WeekNav() {
  const { weekStart, nextWeek, prevWeek } = useCalendarContext();
  const locale = getDateFnsLocale(getLocale());
  const pattern = localizeDatePattern('d MMM', getLocale());
  const step = (move: () => void) => () => {
    hapticTap();
    move();
  };

  return (
    <div
      data-calendar-week-nav
      className="flex items-center justify-between px-2 pb-1"
    >
      <Button
        variant="ghost"
        size="icon"
        className="size-11 rounded-full"
        aria-label={m.calendar_previous_week()}
        onClick={step(prevWeek)}
      >
        <ChevronLeft className="size-5" />
      </Button>
      <span
        className="text-sm font-medium tabular-nums"
        aria-live="polite"
        data-calendar-week-range
      >
        {format(weekStart, pattern, { locale })}
        {' – '}
        {format(addDays(weekStart, 6), pattern, { locale })}
      </span>
      <Button
        variant="ghost"
        size="icon"
        className="size-11 rounded-full"
        aria-label={m.calendar_next_week()}
        onClick={step(nextWeek)}
      >
        <ChevronRight className="size-5" />
      </Button>
    </div>
  );
}

/** The calendar's title, week strip and everything that adjusts the view. */
export function CalendarMobileHeader({ selectedDay, onSelectDay, options }: P) {
  const {
    view,
    goToCurrentMonth,
    goToCurrentWeek,
    goToDate,
    displayedMonth,
    displayedWeeks,
    events,
    weekStart,
  } = useCalendarContext();
  const selectOnStrip = (day: Date) => {
    const last = displayedWeeks.at(-1)?.at(-1);
    // Past the days loaded, the agenda moves its window there first
    if (day < displayedWeeks[0]?.[0] || (last && day > last)) goToDate(day);
    onSelectDay(day);
  };
  const [optionsOpen, setOptionsOpen] = useState(false);
  const { setOpen: setTemplatesOpen } = useTemplateLibrarySidebar();
  const locale = getDateFnsLocale(getLocale());
  const onToday = isToday(selectedDay);
  const now = new Date();
  const onCurrentWeek = now >= weekStart && now < addDays(weekStart, 7);
  const coached = !!coachedAthleteId(useLocation().pathname);
  const titleDate = view === 'month' ? selectedDay : displayedMonth;
  const title = format(titleDate, 'LLLL yyyy', { locale });

  const appBar = useMemo(
    () => ({
      // A coach reads whose calendar it is first, the month under the name
      ...(coached
        ? { subtitle: title }
        : {
            titleContent: (
              <h1 className="truncate pl-1 text-[1.0625rem] font-semibold tracking-tight capitalize">
                {title}
              </h1>
            ),
          }),
      trailing: (
        <>
          {(view === 'month'
            ? !onToday
            : view === 'week' && !onCurrentWeek) && (
            <Button
              variant="ghost"
              className="h-11 rounded-full px-3 text-sm"
              data-calendar-today
              onClick={() => {
                if (view === 'week') goToCurrentWeek();
                else goToCurrentMonth();
                onSelectDay(new Date());
              }}
            >
              {m.nav_tab_today()}
            </Button>
          )}
          <CalendarGoToDate
            current={view === 'week' ? weekStart : titleDate}
            onSelect={(date) => {
              goToDate(date);
              onSelectDay(date);
            }}
            variant="ghost"
            className="size-11 rounded-full"
          />
          <Button
            variant="ghost"
            size="icon"
            className="size-11 rounded-full"
            aria-label={m.calendar_options()}
            data-calendar-options
            onClick={() => setOptionsOpen(true)}
          >
            <SlidersHorizontal className="size-5" />
          </Button>
        </>
      ),
      fullHeight: view === 'month',
    }),
    [
      title,
      coached,
      titleDate,
      weekStart,
      onToday,
      onCurrentWeek,
      view,
      goToCurrentMonth,
      goToCurrentWeek,
      goToDate,
      onSelectDay,
    ],
  );
  useAppBar(appBar);

  return (
    <div className="z-10 border-b bg-background">
      <div className="px-4 pb-2 [&_[role=tablist]]:grid [&_[role=tablist]]:h-10 [&_[role=tablist]]:w-full [&_[role=tablist]]:grid-cols-3">
        <CalendarViewToggle />
      </div>
      {view === 'month' && (
        <WeekStrip
          events={events}
          selectedDay={selectedDay}
          onSelectDay={selectOnStrip}
        />
      )}
      {view === 'week' && <WeekNav />}
      <Dialog open={optionsOpen} onOpenChange={setOptionsOpen}>
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{m.calendar_options()}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3 [&_button[role=combobox]]:h-12 [&_button[role=combobox]]:w-full">
            {options}
            <Button
              variant="outline"
              className="h-12 justify-start"
              data-calendar-template-library
              onClick={() => {
                setOptionsOpen(false);
                setTemplatesOpen(true);
              }}
            >
              <BookOpen className="size-4" />
              {m.template_library()}
            </Button>
            <BulkWorkoutSelectButton />
            <ComplianceLegend />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
