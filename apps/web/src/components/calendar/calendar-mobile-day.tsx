import { MenstrualDayButton } from '@/components/menstrual-cycle';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import { useDroppable } from '@dnd-kit/core';
import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';

import {
  CalendarWeatherDay,
  Event,
  MenstrualCalendarDay,
} from '@openathlete/shared';

import { CalendarWeatherLine } from './calendar-day-weather';
import { CalendarEvent } from './calendar-event';
import { useTemplateLibrarySidebar } from './contexts/template-library-sidebar-context';
import { PeriodSportIcons } from './period-sport-icons';
import { CycleDaySegment } from './utils/cycle-day-layout';

interface P {
  day: Date;
  events: Event[];
  cycleSegments?: CycleDaySegment[];
  /** The day's forecast, when the place has one for it */
  weather?: CalendarWeatherDay;
  /** The athlete's cycle day, on their own calendar */
  menstrual?: MenstrualCalendarDay;
  onOpenMenstrual?: (day: Date) => void;
  isToday: boolean;
  isSelected: boolean;
  onPlan?: (day: Date) => void;
  /** Under the day's sessions */
  footer?: ReactNode;
}

export function CalendarMobileDay({
  day,
  events,
  cycleSegments = [],
  weather,
  menstrual,
  onOpenMenstrual,
  isToday,
  isSelected,
  onPlan,
  footer,
}: P) {
  // On a phone the library covers the days: nothing drops through it
  const { open: libraryOpen } = useTemplateLibrarySidebar();
  const { isOver, setNodeRef } = useDroppable({
    id: day.toISOString(),
    disabled: libraryOpen,
  });
  const dayName = day.toLocaleString(getDateLocale(getLocale()), {
    weekday: 'short',
  });

  return (
    <div
      data-mobile-calendar-day={day.toLocaleDateString('en-CA')}
      data-calendar-day={day.toLocaleDateString('en-CA')}
      data-selected={isSelected || undefined}
      ref={setNodeRef}
      className={cn(
        'flex gap-3 border-b border-border/60 px-4 py-2.5',
        isOver && 'bg-accent',
      )}
    >
      <div className="flex w-10 shrink-0 flex-col items-center pt-0.5">
        <span className="text-2xs font-medium text-muted-foreground uppercase">
          {dayName.replace('.', '')}
        </span>
        <span
          className={cn(
            'flex size-8 items-center justify-center rounded-full text-lg font-semibold',
            isToday && 'bg-primary text-primary-foreground',
          )}
        >
          {day.getDate()}
        </span>
      </div>
      <div className="flex min-h-11 min-w-0 flex-1 flex-col justify-center gap-2">
        {/* Above the sessions, where the grids put it under the number */}
        <CalendarWeatherLine day={weather} />
        {menstrual && onOpenMenstrual && (
          // 44 px to touch, 20 px of the list
          <MenstrualDayButton
            day={menstrual}
            onOpen={() => onOpenMenstrual(day)}
            className="-my-3 h-11 self-start text-xs"
          />
        )}
        {cycleSegments.map((segment, index) => (
          <div
            key={`${segment.cycle.cycleId}-${index}`}
            className="flex items-center gap-1.5"
          >
            <span
              className="size-2 rounded-full"
              style={{
                backgroundColor: segment.cycle.color || 'var(--primary)',
              }}
            />
            <span className="truncate text-xs font-medium">
              {segment.cycle.name}
            </span>
            <PeriodSportIcons cycle={segment.cycle} />
          </div>
        ))}
        {[...events]
          .sort((a, b) => a.startDate.getTime() - b.startDate.getTime())
          .map((event) => (
            <CalendarEvent key={event.eventId} event={event} />
          ))}
        {footer}
      </div>
      {onPlan && events.length === 0 && (
        <button
          type="button"
          aria-label={m.calendar_plan_on_day({
            date: day.toLocaleDateString(getDateLocale(getLocale())),
          })}
          className="-mr-2 flex size-11 shrink-0 items-center justify-center self-start rounded-full text-muted-foreground/70 active:bg-accent"
          onClick={() => onPlan(day)}
        >
          <Plus className="size-5" />
        </button>
      )}
    </div>
  );
}
