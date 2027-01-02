import {
  useMenstrualCycleQuery,
  useMenstrualSettingsQuery,
} from '@/api/menstrual-cycle';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';
import { NO_CAPTURE, NO_CAPTURE_CLASS } from '@/utils/no-capture';
import { format } from 'date-fns';

import { MenstrualCycleDto, menstrualCalendarDays } from '@openathlete/shared';

import { MenstrualDayLogForm } from './menstrual-day-log-form';
import { REGULARITY_LABELS } from './menstrual-labels';
import { MenstrualPeriodSection } from './menstrual-period-section';

/** What the athlete notes on one day, today or before; null is closed */
export function MenstrualDayDialog({
  date,
  onClose,
}: {
  date: Date | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={date !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={NO_CAPTURE_CLASS}
        {...NO_CAPTURE}
        data-menstrual-dialog
      >
        {date && <DayContent date={date} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function DayContent({ date, onClose }: { date: Date; onClose: () => void }) {
  const day = format(date, 'yyyy-MM-dd');
  const { data, isError, refetch } = useMenstrualCycleQuery(day);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{m.menstrual_title()}</DialogTitle>
        <DialogDescription>
          {date.toLocaleDateString(getDateLocale(getLocale()), {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          })}
        </DialogDescription>
      </DialogHeader>
      {data ? (
        <div className="space-y-6">
          <Summary day={day} cycle={data} />
          <MenstrualPeriodSection day={day} periods={data.periods} />
          <MenstrualDayLogForm
            key={day}
            day={day}
            log={data.dayLogs.find((log) => log.date === day)}
            onSaved={onClose}
          />
        </div>
      ) : isError ? (
        <div className="space-y-3">
          <p role="alert" className="text-sm text-muted-foreground">
            {m.menstrual_load_failed()}
          </p>
          <Button variant="outline" onClick={() => void refetch()}>
            {m.offline_retry()}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <Skeleton className="h-11" />
          <Skeleton className="h-24" />
          <Skeleton className="h-48" />
        </div>
      )}
    </>
  );
}

function Summary({ day, cycle }: { day: string; cycle: MenstrualCycleDto }) {
  const { data: settings } = useMenstrualSettingsQuery();
  const { averageLength, regularity } = cycle.summary;
  const cycleDay = menstrualCalendarDays(cycle.periods, {
    from: day,
    to: day,
    today: day,
  })[day]?.cycleDay;
  const facts = [
    cycleDay && m.menstrual_cycle_day_label({ day: cycleDay }),
    averageLength &&
      m.menstrual_average_length({ days: Math.round(averageLength) }),
    // Bleeding on hormonal contraception says nothing about regularity
    averageLength &&
      !settings?.hormonalContraception &&
      REGULARITY_LABELS[regularity](),
  ].filter(Boolean);
  if (facts.length === 0) return null;
  return (
    <p className="rounded-lg bg-muted px-3 py-2 text-sm" data-menstrual-summary>
      {facts.join(' · ')}
    </p>
  );
}
