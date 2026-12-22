import { useSwipeStep } from '@/hooks/use-swipe-step';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { hapticSelection, hapticTap } from '@/utils/haptics';
import { getDateFnsLocale, localizeDatePattern } from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import {
  addDays,
  addMonths,
  format,
  isSameDay,
  isSameMonth,
  isToday,
} from 'date-fns';
import { useMemo, useState } from 'react';

import { EVENT_TYPE, type Event } from '@openathlete/shared';

import {
  type ComplianceStatus,
  complianceDotClass,
  getCompliance,
  isPlannedEvent,
} from './utils/compliance';
import { monthMondays } from './utils/month-weeks';

interface P {
  events: Event[];
  selectedDay: Date;
  onSelectDay: (day: Date) => void;
  /** Never unfolds to the month: only the week's events are loaded */
  weekOnly?: boolean;
}

const NO_STATUS: ComplianceStatus[] = [];

/**
 * The week around the selected day, or its whole month once pulled down: a
 * tap picks a day, a swipe steps to the next week or month.
 */
export function WeekStrip({
  events,
  selectedDay,
  onSelectDay,
  weekOnly = false,
}: P) {
  const [expanded, setExpanded] = useState(false);
  const locale = getDateFnsLocale(getLocale());
  const mondays = monthMondays(selectedDay);
  const statuses = useMemo(() => {
    const byDay: Record<string, ComplianceStatus[]> = {};
    for (const event of events) {
      // A done session shows as its activity, in the colour of its outcome
      const status = isPlannedEvent(event)
        ? getCompliance(event).status
        : event.type === EVENT_TYPE.ACTIVITY &&
            !events.some(
              (other) =>
                isPlannedEvent(other) &&
                other.relatedActivity?.eventId === event.eventId,
            )
          ? 'complete'
          : undefined;
      if (status) (byDay[event.startDate.toDateString()] ??= []).push(status);
    }
    return byDay;
  }, [events]);

  const swipe = useSwipeStep<HTMLDivElement>({
    onStep: (direction) =>
      onSelectDay(
        expanded
          ? addMonths(selectedDay, direction)
          : addDays(selectedDay, direction * 7),
      ),
    onPull: weekOnly ? undefined : (direction) => setExpanded(direction > 0),
  });

  return (
    <div className="overflow-hidden">
      <div className="grid grid-cols-7 px-2" aria-hidden>
        {Array.from({ length: 7 }, (_, index) => (
          <span
            key={index}
            className="text-center text-2xs font-medium text-muted-foreground uppercase"
          >
            {format(addDays(mondays[0], index), 'EEEEE', { locale })}
          </span>
        ))}
      </div>
      <div data-calendar-week-strip {...swipe}>
        {mondays.map((monday) => {
          const shown =
            expanded ||
            (selectedDay >= monday && selectedDay < addDays(monday, 7));
          return (
            <div
              key={monday.toISOString()}
              className={cn(
                'grid transition-[grid-template-rows,visibility] duration-(--motion-base) ease-app motion-reduce:transition-none',
                shown ? 'grid-rows-[1fr]' : 'invisible grid-rows-[0fr]',
              )}
            >
              <div className="grid min-h-0 grid-cols-7 overflow-hidden px-2">
                {Array.from({ length: 7 }, (_, index) => {
                  const day = addDays(monday, index);
                  const selected = isSameDay(day, selectedDay);
                  const today = isToday(day);
                  return (
                    <button
                      key={day.toISOString()}
                      type="button"
                      aria-pressed={selected}
                      aria-label={format(
                        day,
                        localizeDatePattern('EEEE d MMMM', getLocale()),
                        { locale },
                      )}
                      className="flex h-12 flex-col items-center justify-center gap-0.5"
                      onClick={() => {
                        hapticSelection();
                        onSelectDay(day);
                      }}
                    >
                      <span
                        className={cn(
                          'flex size-8 items-center justify-center rounded-full text-[0.9375rem] font-medium tabular-nums transition-colors',
                          selected && 'bg-primary text-primary-foreground',
                          !selected && today && 'bg-secondary font-semibold',
                          !selected &&
                            !isSameMonth(day, selectedDay) &&
                            'text-muted-foreground/60',
                        )}
                      >
                        {format(day, 'd')}
                      </span>
                      <span className="flex h-1.5 gap-0.5">
                        {(statuses[day.toDateString()] ?? NO_STATUS)
                          .slice(0, 3)
                          .map((status, dot) => (
                            <span
                              key={dot}
                              className={cn(
                                'size-1.5 rounded-full',
                                complianceDotClass[status],
                              )}
                            />
                          ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      {!weekOnly && (
        <button
          type="button"
          className="relative flex h-6 w-full items-center after:absolute after:inset-x-0 after:-inset-y-2.5 justify-center"
          aria-expanded={expanded}
          aria-label={
            expanded ? m.calendar_show_week() : m.calendar_show_month()
          }
          data-calendar-strip-toggle
          onClick={() => {
            hapticTap();
            setExpanded((value) => !value);
          }}
        >
          <span className="h-1 w-9 rounded-full bg-muted-foreground/30" />
        </button>
      )}
    </div>
  );
}
