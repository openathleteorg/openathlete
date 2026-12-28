import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateFnsLocale, localizeDatePattern } from '@/utils/locales';
import { differenceInCalendarDays, format } from 'date-fns';
import { Flag } from 'lucide-react';
import { Link } from 'react-router-dom';

import type { Event } from '@openathlete/shared';

/** The next race and the days left before it. */
export function RaceCard({
  race,
  now,
  to,
}: {
  race: Event;
  now: Date;
  to: string;
}) {
  return (
    <Link
      to={to}
      className="flex items-center gap-3 rounded-2xl bg-primary p-4 text-primary-foreground active:opacity-90"
    >
      <Flag className="size-5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{race.name}</span>
        <span className="block text-sm opacity-75">
          {format(
            race.startDate,
            localizeDatePattern('d MMMM yyyy', getLocale()),
            { locale: getDateFnsLocale(getLocale()) },
          )}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block text-2xl leading-none font-semibold">
          {differenceInCalendarDays(race.startDate, now)}
        </span>
        <span className="text-xs opacity-75">{m.today_days_left()}</span>
      </span>
    </Link>
  );
}
