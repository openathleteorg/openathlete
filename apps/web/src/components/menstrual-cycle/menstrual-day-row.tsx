import { m } from '@/paraglide/messages';
import { NO_CAPTURE, NO_CAPTURE_CLASS } from '@/utils/no-capture';
import { cn } from '@/utils/shadcn';
import { Droplet } from 'lucide-react';

import { MenstrualCalendarDay } from '@openathlete/shared';

/**
 * The cycle day under a day of the athlete's own calendar, which opens what
 * they noted. `data-menstrual-day` keeps a press on it from starting the
 * day's own drag or menu.
 */
export function MenstrualDayButton({
  day,
  onOpen,
  className,
}: {
  day: MenstrualCalendarDay;
  onOpen: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      data-menstrual-day
      data-period={day.period || undefined}
      aria-label={
        day.period
          ? m.menstrual_cycle_day_period_label({ day: day.cycleDay })
          : m.menstrual_cycle_day_label({ day: day.cycleDay })
      }
      onClick={onOpen}
      className={cn(
        'group/menstrual inline-flex items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
        NO_CAPTURE_CLASS,
        className,
      )}
      {...NO_CAPTURE}
    >
      <span
        aria-hidden
        className={cn(
          'inline-flex h-4 items-center gap-1 rounded-full px-1.5 tabular-nums group-hover/menstrual:bg-accent',
          day.period
            ? 'bg-chart-6/15 text-foreground'
            : 'text-muted-foreground',
        )}
      >
        {/* Filled on a period day, so the tint is not the only sign */}
        <Droplet
          className={cn(
            'size-3 shrink-0',
            day.period && 'fill-chart-6 text-chart-6',
          )}
        />
        {m.menstrual_cycle_day({ day: day.cycleDay })}
      </span>
    </button>
  );
}

/**
 * Its line in the month and week grids, under the weather and with the same
 * rule: `reserved` keeps the height on the days of a week that have none, so
 * the bars crossing the week stay level.
 */
export function MenstrualDayRow({
  day,
  reserved,
  onOpen,
}: {
  day: MenstrualCalendarDay | undefined;
  reserved: boolean;
  onOpen: () => void;
}) {
  if (!day && !reserved) return null;
  return (
    <div
      className="flex h-5 shrink-0 justify-center text-[11px] leading-4"
      data-menstrual-row
    >
      {day && <MenstrualDayButton day={day} onOpen={onOpen} className="h-4" />}
    </div>
  );
}
