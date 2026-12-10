import { formatMetricValue } from '@/components/metrics/metric-stats';
import { m } from '@/paraglide/messages';
import { metricTypeLabelMap } from '@/utils/label-map/core/metric-type.label-map';
import { Units, unitsFor } from '@/utils/units';

import {
  CoachAlertDto,
  CoachDashboardColumn,
  METRIC_TYPE,
  UnitSystem,
  formZone,
  painOutOf10,
} from '@openathlete/shared';

/** One line a coach reads at a glance. */
export function alertText(
  alert: CoachAlertDto,
  unitSystem: UnitSystem = 'METRIC',
): string {
  switch (alert.type) {
    case 'pain':
      return m.coach_alert_pain({
        location: alert.location,
        score: painOutOf10(alert.painScore),
      });
    case 'inactive':
      return alert.days === null
        ? m.coach_alert_never_active()
        : m.coach_alert_inactive({ days: alert.days });
    case 'baseline': {
      const isType = alert.metricKey in metricTypeLabelMap;
      const type = alert.metricKey as METRIC_TYPE;
      const metric = isType
        ? metricTypeLabelMap[type]
        : (alert.label ?? alert.metricKey);
      const format = (value: number | null) =>
        value === null
          ? '–'
          : isType
            ? formatMetricValue(type, value, unitSystem)
            : `${Number(value.toFixed(1))}${alert.unit ? ` ${alert.unit}` : ''}`;
      const values = {
        metric,
        value: format(alert.current),
        low: format(alert.low),
        high: format(alert.high),
      };
      return alert.high !== null &&
        alert.current !== null &&
        alert.current > alert.high
        ? m.coach_alert_baseline_above(values)
        : m.coach_alert_baseline_below(values);
    }
    case 'threshold': {
      const type = alert.metricType as METRIC_TYPE;
      const metric = metricTypeLabelMap[type] ?? alert.metricType;
      const value = formatMetricValue(type, alert.value, unitSystem);
      return alert.max !== null && alert.value > alert.max
        ? m.coach_alert_threshold_above({
            metric,
            value,
            bound: formatMetricValue(type, alert.max, unitSystem),
          })
        : m.coach_alert_threshold_below({
            metric,
            value,
            bound: formatMetricValue(
              type,
              alert.min ?? alert.value,
              unitSystem,
            ),
          });
    }
  }
}

export function formatSeconds(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function formatMeters(
  meters: number,
  units: Units = unitsFor('METRIC'),
): string {
  const label = units.distanceUnit;
  if (!meters) return `0 ${label}`;
  const dist = units.distanceValue(meters);
  return dist % 1 === 0 ? `${dist} ${label}` : `${dist.toFixed(1)} ${label}`;
}

/** The title of a dashboard column */
export function columnLabel(column: CoachDashboardColumn): string {
  switch (column) {
    case 'sessions':
      return m.coach_column_sessions();
    case 'volume':
      return m.coach_column_volume();
    case 'distance':
      return m.coach_column_distance();
    case 'form':
      return m.coach_column_form();
    case 'rpe':
      return m.coach_column_rpe();
    case 'lastActivity':
      return m.last_activity();
    case 'questionnaires':
      return m.questionnaires();
    default:
      return metricTypeLabelMap[column as METRIC_TYPE] ?? column;
  }
}

/** How fresh the athlete is, on the zones of the training status */
export function formTone(tsb: number): 'tired' | 'ready' | 'detraining' {
  const zone = formZone(tsb);
  return zone === 'fatigue'
    ? 'tired'
    : zone === 'fresh'
      ? 'detraining'
      : 'ready';
}

/** Text colour of a form tone, from the theme's status tokens */
export const formToneClass: Record<ReturnType<typeof formTone>, string> = {
  tired: 'text-status-alert',
  ready: 'text-status-ok',
  detraining: 'text-status-info',
};
