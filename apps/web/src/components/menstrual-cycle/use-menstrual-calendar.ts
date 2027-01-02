import {
  useMenstrualCycleQuery,
  useMenstrualSettingsQuery,
} from '@/api/menstrual-cycle';
import { format } from 'date-fns';
import { useMemo } from 'react';

import {
  MenstrualCalendarDay,
  menstrualCalendarDays,
} from '@openathlete/shared';

const NO_DAYS: Record<string, MenstrualCalendarDay> = {};

/**
 * The cycle day of each day on screen, by date (YYYY-MM-DD). `own` is whether
 * this is the signed-in athlete's calendar: nothing is asked for otherwise,
 * nor while the tracking is off.
 */
export function useMenstrualCalendar(
  own: boolean,
  firstDay: Date | undefined,
  lastDay: Date | undefined,
) {
  const { data: settings } = useMenstrualSettingsQuery(own);
  const tracking = own && !!settings?.enabled;
  const today = format(new Date(), 'yyyy-MM-dd');
  // Every period comes back whatever the day: one request for all months
  const { data } = useMenstrualCycleQuery(today, tracking);

  const from = firstDay && format(firstDay, 'yyyy-MM-dd');
  const to = lastDay && format(lastDay, 'yyyy-MM-dd');
  const periods = tracking ? data?.periods : undefined;
  const byDate = useMemo(
    () =>
      periods && from && to
        ? menstrualCalendarDays(periods, { from, to, today })
        : NO_DAYS,
    [periods, from, to, today],
  );
  return { tracking, byDate };
}
