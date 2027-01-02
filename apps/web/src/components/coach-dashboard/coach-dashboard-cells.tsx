import {
  formatMetricValue,
  hasOwnUnit,
} from '@/components/metrics/metric-stats';
import { StatusBadge } from '@/components/ui/status-badge';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getPath } from '@/routes/paths';
import { getDateFnsLocale } from '@/utils/locales';
import { getMetricUnit } from '@/utils/metric-unit';
import { formatPercent, formatSigned } from '@/utils/number-format';
import { cn } from '@/utils/shadcn';
import { statusTextClass } from '@/utils/status-tone';
import { formatDistanceToNowStrict } from 'date-fns';
import { Link } from 'react-router-dom';

import {
  CoachDashboardAthleteRowDto,
  CoachDashboardColumn,
  CustomMetricDto,
  METRIC_TYPE,
} from '@openathlete/shared';

import {
  formTone,
  formToneClass,
  formatCustomValue,
  formatMeters,
  formatSeconds,
} from './coach-dashboard-format';
import { ReadinessCell } from './readiness';

type Row = CoachDashboardAthleteRowDto;

export function ComplianceBadge({ row }: { row: Row }) {
  // Nothing was planned: there is nothing to comply with
  if (row.plannedSessions === 0) return null;
  const compliance = row.compliancePercent;
  return (
    <StatusBadge
      tone={compliance >= 80 ? 'ok' : compliance >= 50 ? 'watch' : 'alert'}
    >
      {formatPercent(compliance / 100)}
    </StatusBadge>
  );
}

/** Fitness and fatigue, then form coloured by the training status zones. */
export function Form({ row }: { row: Row }) {
  if (!row.form) return <span className="text-muted-foreground">–</span>;
  const { ctl, atl, tsb } = row.form;
  const tone = formTone(tsb);
  return (
    <div
      className="flex flex-col text-sm"
      title={`${m.fitness_ctl()} ${ctl.toFixed(0)} · ${m.fatigue_atl()} ${atl.toFixed(0)} · ${m.tsb_balance()} ${formatSigned(tsb)}`}
    >
      <span className="tabular-nums">
        {ctl.toFixed(0)} / {atl.toFixed(0)}
      </span>
      <span className={cn('text-xs tabular-nums', formToneClass[tone])}>
        {m.coach_form_value({ tsb: formatSigned(tsb) })}
      </span>
    </div>
  );
}

export function LastActivity({ row }: { row: Row }) {
  if (!row.lastActivityAt)
    return <span className="text-muted-foreground">–</span>;
  return (
    <span className="text-sm text-muted-foreground">
      {formatDistanceToNowStrict(new Date(row.lastActivityAt), {
        addSuffix: true,
        locale: getDateFnsLocale(getLocale()),
      })}
    </span>
  );
}

/** The coach's questionnaires of the period: answered of those due */
export function Questionnaires({ row }: { row: Row }) {
  const { due, answered, lastAnsweredAt } = row.questionnaires;
  if (due === 0 && !lastAnsweredAt)
    return <span className="text-muted-foreground">–</span>;
  return (
    <Link
      to={`${getPath(['dashboard', 'questionnaires'])}/${row.athleteId}`}
      className="flex flex-col hover:underline"
      title={m.questionnaire_dashboard_cell({ answered, due })}
    >
      {due > 0 && (
        <span
          className={cn(
            'tabular-nums',
            answered < due && statusTextClass.watch,
          )}
        >
          {answered} / {due}
        </span>
      )}
      {lastAnsweredAt && (
        <span className="text-xs text-muted-foreground">
          {formatDistanceToNowStrict(new Date(lastAnsweredAt), {
            addSuffix: true,
            locale: getDateFnsLocale(getLocale()),
          })}
        </span>
      )}
    </Link>
  );
}

/** Up or down from the period before, in the figure's own format */
export function Delta({
  now,
  before,
  format = (value) => String(value),
}: {
  now: number;
  before: number;
  format?: (value: number) => string;
}) {
  const diff = now - before;
  if (diff === 0) {
    return <span className="text-xs text-muted-foreground">=</span>;
  }
  return (
    <span
      className="text-xs tabular-nums text-muted-foreground"
      title={m.coach_compare_before({ value: format(before) })}
      data-coach-delta
    >
      {diff > 0 ? '▲' : '▼'} {format(Math.abs(diff))}
    </span>
  );
}

/** One cell of the dashboard table, for the column the coach chose */
export function ColumnCell({
  column,
  row,
  custom,
}: {
  column: CoachDashboardColumn;
  row: Row;
  /** The coach's measure, for a custom:<id> column */
  custom?: CustomMetricDto;
}) {
  const units = useUnits();
  const formatDist = (meters: number) => formatMeters(meters, units);
  const previous = row.previous;
  switch (column) {
    case 'sessions':
      return (
        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <span className="tabular-nums">
              {row.completedSessions}/{row.plannedSessions}
            </span>
            <ComplianceBadge row={row} />
          </div>
          {previous && (
            <Delta
              now={row.completedSessions}
              before={previous.completedSessions}
            />
          )}
        </div>
      );
    case 'volume':
      return (
        <div className="flex flex-col tabular-nums">
          <span>{formatSeconds(row.completedTime)}</span>
          {previous ? (
            <Delta
              now={row.completedTime}
              before={previous.completedTime}
              format={formatSeconds}
            />
          ) : (
            <span className="text-xs text-muted-foreground">
              {formatDist(row.completedDistance)}
            </span>
          )}
        </div>
      );
    case 'distance':
      return (
        <div className="flex flex-col tabular-nums">
          <span>{formatDist(row.completedDistance)}</span>
          {previous && (
            <Delta
              now={row.completedDistance}
              before={previous.completedDistance}
              format={formatDist}
            />
          )}
        </div>
      );
    case 'form':
      return <Form row={row} />;
    case 'rpe':
      return row.averageRpe === null ? (
        <span className="text-muted-foreground">–</span>
      ) : (
        <span className="tabular-nums">{row.averageRpe}</span>
      );
    case 'lastActivity':
      return <LastActivity row={row} />;
    case 'questionnaires':
      return <Questionnaires row={row} />;
    case 'readiness':
      return <ReadinessCell row={row} />;
    default: {
      if (custom) {
        const value = row.customMetrics[column];
        return value ? (
          <span className="tabular-nums" title={value.date}>
            {formatCustomValue(value.value, custom, getLocale())}
          </span>
        ) : (
          <span className="text-muted-foreground">–</span>
        );
      }
      const type = column as METRIC_TYPE;
      const reading = row.metrics[type];
      if (!reading) return <span className="text-muted-foreground">–</span>;
      const flagged = row.alerts.some(
        (alert) => alert.type === 'threshold' && alert.metricType === type,
      );
      return (
        <span
          className={cn(
            'tabular-nums',
            flagged && cn('font-semibold', statusTextClass.alert),
          )}
          title={reading.date}
        >
          {formatMetricValue(type, reading.value, units.unitSystem)}
          {!hasOwnUnit(type) && getMetricUnit(type, units.unitSystem) && (
            <span className="ml-0.5 text-xs text-muted-foreground">
              {getMetricUnit(type, units.unitSystem)}
            </span>
          )}
        </span>
      );
    }
  }
}
