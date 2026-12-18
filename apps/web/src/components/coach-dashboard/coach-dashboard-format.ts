import {
  formatMetricValue,
  hasOwnUnit,
} from '@/components/metrics/metric-stats';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { metricTypeLabelMap } from '@/utils/label-map/core/metric-type.label-map';
import { getMetricUnit } from '@/utils/metric-unit';
import { Units, unitsFor } from '@/utils/units';

import {
  CoachAlertDto,
  CoachDashboardAthleteRowDto,
  CoachDashboardColumn,
  METRIC_TYPE,
  ReadinessDto,
  ReadinessSignalDto,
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
    case 'not_connected':
      return m.coach_alert_not_connected();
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
      // The side of the norm's middle: a watch can sit just inside the band
      return alert.current !== null &&
        alert.low !== null &&
        alert.high !== null &&
        alert.current > (alert.low + alert.high) / 2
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
export function columnLabel(
  column: CoachDashboardColumn,
  custom?: { name: string },
): string {
  if (custom) return custom.name;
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
    case 'readiness':
      return m.coach_column_readiness();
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

export type ReadinessLevel = ReadinessDto['level'];

export const readinessLevelLabel = (level: ReadinessLevel): string =>
  ({
    ok: m.readiness_level_ok,
    watch: m.readiness_level_watch,
    alert: m.readiness_level_alert,
    unknown: m.readiness_level_unknown,
  })[level]();

/** What a signal is about, in the coach's words */
export function signalTitle(signal: ReadinessSignalDto): string {
  switch (signal.kind) {
    case 'pain':
      return m.readiness_signal_pain({ location: signal.label ?? '' });
    case 'form':
      return signal.level === 'usual'
        ? m.tsb_balance()
        : m.readiness_signal_form();
    case 'questionnaire_missing':
      return m.readiness_signal_questionnaire();
    case 'custom':
      return signal.label ?? '';
    default:
      return signal.metricType
        ? (metricTypeLabelMap[signal.metricType as METRIC_TYPE] ??
            signal.metricType)
        : signal.kind;
  }
}

/** A value of the signal, in the coach's units */
export function signalValueFormatter(
  signal: Pick<ReadinessSignalDto, 'metricType' | 'unit'>,
  unitSystem: UnitSystem,
  withUnit = true,
): (value: number) => string {
  if (signal.metricType) {
    const type = signal.metricType as METRIC_TYPE;
    const unit =
      !withUnit || hasOwnUnit(type) ? '' : getMetricUnit(type, unitSystem);
    return (value) =>
      `${formatMetricValue(type, value, unitSystem)}${unit ? ` ${unit}` : ''}`;
  }
  const unit = !withUnit
    ? ''
    : signal.unit === '/10'
      ? signal.unit
      : signal.unit && ` ${signal.unit}`;
  return (value) =>
    `${value.toLocaleString(getLocale(), { maximumFractionDigits: 1 })}${unit}`;
}

/** The value against the norm, or what the signal counts */
export function signalDetail(
  signal: ReadinessSignalDto,
  unitSystem: UnitSystem,
): string | null {
  if (signal.kind === 'questionnaire_missing') {
    return m.readiness_questionnaire_count({
      answered: signal.current ?? 0,
      due: signal.high ?? 0,
    });
  }
  if (signal.current === null) return null;
  if (signal.kind === 'form') {
    return m.coach_form_value({
      tsb: (signal.current > 0 ? '+' : '') + signal.current.toFixed(0),
    });
  }
  const format = signalValueFormatter(signal, unitSystem);
  return signal.low !== null && signal.high !== null
    ? m.readiness_value_norm({
        value: format(signal.current),
        low: signalValueFormatter(signal, unitSystem, false)(signal.low),
        high: format(signal.high),
      })
    : format(signal.current);
}

/** Signals that count: neither usual nor already seen */
export const activeSignals = (readiness: ReadinessDto) =>
  readiness.signals.filter(
    (signal) => signal.level !== 'usual' && !signal.acknowledged,
  );

export const firstName = (row: CoachDashboardAthleteRowDto) =>
  row.firstName?.trim() || row.lastName?.trim() || row.email || '';

/** A custom measure's value, with its own decimals, in the app's language */
export const formatCustomValue = (
  value: number,
  { decimals, unit }: { decimals: number; unit: string },
  locale: string,
) =>
  `${value.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}${unit ? ` ${unit}` : ''}`;
