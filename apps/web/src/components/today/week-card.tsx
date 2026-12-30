import { complianceDotClass } from '@/components/calendar/utils/compliance';
import {
  type WeekTotals,
  formatCompactDuration,
} from '@/components/calendar/utils/week-summary';
import { SectionLabel } from '@/components/ui/section-label';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getPath } from '@/routes/paths';
import { getDateFnsLocale } from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import { format, isSameDay } from 'date-fns';
import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';

import type { WeekDay } from './week-days';

const RADIUS = 34;

/** The week's time, as a ring that fills on arrival. */
function WeekRing({ week }: { week: WeekTotals }) {
  const { planned, done } = week.duration;
  const share = planned ? Math.min(1, done / planned) : done ? 1 : 0;
  const full = share === 1;
  return (
    <span className="relative flex size-20 shrink-0 items-center justify-center">
      <svg
        viewBox="0 0 80 80"
        className="absolute inset-0 -rotate-90"
        aria-hidden
      >
        <circle
          cx="40"
          cy="40"
          r={RADIUS}
          fill="none"
          strokeWidth="8"
          className="stroke-secondary"
        />
        {share > 0 && (
          <motion.circle
            cx="40"
            cy="40"
            r={RADIUS}
            fill="none"
            strokeWidth="8"
            strokeLinecap="round"
            className={full ? 'stroke-green-500' : 'stroke-primary'}
            initial={{ pathLength: 0 }}
            animate={{ pathLength: share }}
            transition={{ duration: 0.9, ease: [0.32, 0.72, 0, 1], delay: 0.1 }}
          />
        )}
      </svg>
      {full && planned > 0 ? (
        <motion.span
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{
            type: 'spring',
            stiffness: 380,
            damping: 18,
            delay: 0.8,
          }}
        >
          <Check
            className="size-7 text-green-600 dark:text-green-400"
            aria-hidden
          />
        </motion.span>
      ) : (
        <span className="text-lg font-semibold tabular-nums">
          {Math.round(share * 100)}
          <span className="text-xs font-medium text-muted-foreground">%</span>
        </span>
      )}
    </span>
  );
}

/** What the week asked for, what is done, and how each day went. */
export function WeekCard({
  week,
  days,
  now,
  to = getPath(['dashboard', 'calendar']),
}: {
  week: WeekTotals;
  days: WeekDay[];
  now: Date;
  to?: string;
}) {
  const locale = getDateFnsLocale(getLocale());
  return (
    <Link
      to={to}
      className="block rounded-2xl border bg-card p-4 transition-transform duration-(--motion-fast) active:scale-[0.985]"
      data-week-card
    >
      <span className="flex items-center gap-4">
        <WeekRing week={week} />
        <span className="min-w-0 flex-1">
          <SectionLabel>{m.today_this_week()}</SectionLabel>
          <span className="mt-0.5 block text-2xl font-semibold tracking-tight tabular-nums">
            {week.duration.done
              ? formatCompactDuration(week.duration.done)
              : '0h'}
          </span>
          <span className="block truncate text-sm text-muted-foreground">
            {week.duration.planned > 0
              ? m.today_week_planned({
                  duration: formatCompactDuration(week.duration.planned),
                })
              : m.today_week_nothing_planned()}
          </span>
        </span>
      </span>
      <span className="mt-4 grid grid-cols-7" aria-hidden>
        {days.map(({ date, status }) => {
          const today = isSameDay(date, now);
          return (
            <span
              key={date.getTime()}
              className="flex flex-col items-center gap-1.5"
            >
              <span
                className={cn(
                  'flex size-7 items-center justify-center rounded-full text-xs font-medium text-muted-foreground uppercase',
                  today && 'bg-primary text-primary-foreground',
                )}
              >
                {format(date, 'EEEEE', { locale })}
              </span>
              <span
                className={cn(
                  'size-2 rounded-full',
                  status ? complianceDotClass[status] : 'bg-secondary',
                )}
              />
            </span>
          );
        })}
      </span>
    </Link>
  );
}
