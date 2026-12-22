import { useCoachDashboardQuery } from '@/api/coach';
import {
  useGetMyEventsQuery,
  useGetUpcomingCompetitionsQuery,
} from '@/api/event';
import { AthleteDigestCard } from '@/components/ai-insight/athlete-digest-card';
import { summarizeWeek } from '@/components/calendar/utils/week-summary';
import { ColumnCell } from '@/components/coach-dashboard/coach-dashboard-cells';
import {
  alertText,
  columnLabel,
  firstName,
} from '@/components/coach-dashboard/coach-dashboard-format';
import { ConnectReminder } from '@/components/coach-dashboard/connect-reminder';
import { ReadinessDetails } from '@/components/coach-dashboard/readiness';
import { useCoachColumns } from '@/components/coach-dashboard/use-coach-columns';
import { GarminAttribution } from '@/components/garmin-attribution/garmin-attribution';
import { RaceCard } from '@/components/today/race-card';
import { WeekCard } from '@/components/today/week-card';
import { weekDays } from '@/components/today/week-days';
import { ScreenSkeleton } from '@/components/ui/screen-skeleton';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import {
  endOfDay,
  endOfWeek,
  startOfDay,
  startOfWeek,
  subDays,
} from 'date-fns';
import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';

const WEEK = { weekStartsOn: 1 } as const;

/**
 * An athlete at a glance for their coach, on a phone: what calls for an
 * answer, their week, their state of the day, then the figures followed.
 */
export function AthleteSummaryView({ athleteId }: { athleteId: number }) {
  const units = useUnits();
  const [now] = useState(() => new Date());
  // The same days as the coach's home: already loaded when coming from there
  const { data: dashboard, isPending } = useCoachDashboardQuery(
    startOfDay(subDays(now, 6)),
    endOfDay(now),
    undefined,
    false,
  );
  const { data: events, isPending: eventsPending } = useGetMyEventsQuery(
    true,
    athleteId,
    startOfWeek(now, WEEK),
    endOfWeek(now, WEEK),
  );
  const { data: races } = useGetUpcomingCompetitionsQuery(true, athleteId);
  const { columns, customColumns } = useCoachColumns();
  const row = dashboard?.athletes.find((item) => item.athleteId === athleteId);
  const calendar = `${getPath(['dashboard', 'calendar'])}/${athleteId}`;
  const race = races?.[0];

  if (isPending || eventsPending) return <ScreenSkeleton />;

  // The state of the day already lists pain and what left the norm
  const alerts =
    row?.alerts.filter(
      (alert) =>
        'locked' in row.readiness ||
        (alert.type !== 'pain' && alert.type !== 'baseline'),
    ) ?? [];
  const figures = columns.filter(
    (column) => column !== 'readiness' && column !== 'lastActivity',
  );

  return (
    <div className="flex flex-col gap-4 p-4" data-athlete-summary>
      {alerts.length > 0 && row && (
        <ul className="space-y-2">
          {alerts.map((alert, index) => (
            <li
              key={`${alert.type}-${index}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-status-watch-soft px-4 py-3 text-sm font-medium text-status-watch"
              data-coach-alert={alert.type}
            >
              <AlertTriangle className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">
                {alertText(alert, units.unitSystem)}
              </span>
              {alert.type === 'not_connected' && (
                <ConnectReminder
                  athleteId={row.athleteId}
                  name={firstName(row)}
                  remindedAt={alert.remindedAt}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      <WeekCard
        week={summarizeWeek(events ?? [])}
        days={weekDays(events ?? [], startOfWeek(now, WEEK), now)}
        now={now}
        to={calendar}
      />
      {race && (
        <RaceCard
          race={race}
          now={now}
          to={`${calendar}?event=${race.eventId}`}
        />
      )}
      {row && !('locked' in row.readiness) && (
        <section className="rounded-2xl border bg-card p-4">
          <ReadinessDetails row={row} readiness={row.readiness} />
        </section>
      )}
      {row && figures.length > 0 && (
        <section aria-label={m.metrics()}>
          <dl className="grid grid-cols-2 gap-2">
            {figures.map((column) => (
              <div
                key={column}
                className="rounded-2xl border bg-card px-4 py-3"
              >
                <dt className="truncate text-xs text-muted-foreground">
                  {columnLabel(column, customColumns.get(column))}
                </dt>
                <dd className="mt-0.5 text-sm font-medium">
                  <ColumnCell
                    column={column}
                    row={row}
                    custom={customColumns.get(column)}
                  />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <AthleteDigestCard athleteId={athleteId} />
      <GarminAttribution athleteId={athleteId} />
    </div>
  );
}
