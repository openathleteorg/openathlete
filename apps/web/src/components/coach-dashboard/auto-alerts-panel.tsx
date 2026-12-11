import { useCustomMetricsQuery } from '@/api/custom-metric';
import { FeatureGate } from '@/components/supporter-perks/locks';
import { Switch } from '@/components/ui/switch';
import { m } from '@/paraglide/messages';
import { metricTypeLabelMap } from '@/utils/label-map/core/metric-type.label-map';
import { ExternalLink } from 'lucide-react';

import {
  Feature,
  METRIC_PROFILES,
  MONITORED_METRIC_TYPES,
  MonitoredMetricType,
  autoAlertEnabled,
} from '@openathlete/shared';

import { useCoachDashboardSettings } from './use-coach-dashboard-settings';

export const MONITORING_METHOD_URL =
  'https://docs.openathlete.org/docs/guides/monitoring';

const RULES: Partial<Record<MonitoredMetricType, () => string>> = {
  HRV_LAST_NIGHT_AVG: m.coach_auto_rule_hrv,
  HR_REST: m.coach_auto_rule_hr_rest,
  SLEEP_DURATION: m.coach_auto_rule_sleep,
  SLEEP_SCORE: m.coach_auto_rule_sleep_score,
  HOOPER_INDEX: m.coach_auto_rule_hooper,
  WEIGHT: m.coach_auto_rule_weight,
};

/** Metrics the coach can turn into automatic alerts */
const ALERT_METRICS = MONITORED_METRIC_TYPES.filter(
  (type) => METRIC_PROFILES[type].alerts && RULES[type],
);

/**
 * Alerts on each athlete's own norm: one switch per metric, nothing to set
 * per athlete. Turning one off never closes an alert already shown.
 */
export function AutoAlertsPanel() {
  const { settings, updateSettings } = useCoachDashboardSettings();
  const { autoAlerts } = settings;
  const { data: customMetrics = [] } = useCustomMetricsQuery();
  // A neutral measure is a trend: it never alerts, so it has no switch
  const switches = [
    ...ALERT_METRICS.map((type) => ({
      key: type,
      label: metricTypeLabelMap[type],
      rule: RULES[type]?.() ?? '',
    })),
    ...customMetrics
      .filter((metric) => !metric.archived && metric.direction !== 'NEUTRAL')
      .map((metric) => ({
        key: `custom:${metric.customMetricId}`,
        label: metric.name,
        rule: m.coach_auto_rule_custom(),
      })),
  ];

  const setMetric = (key: string, enabled: boolean) =>
    updateSettings((current) => ({
      ...current,
      autoAlerts: {
        ...current.autoAlerts,
        metrics: { ...current.autoAlerts.metrics, [key]: enabled },
      },
    }));
  const setPush = (push: boolean) =>
    updateSettings((current) => ({
      ...current,
      autoAlerts: { ...current.autoAlerts, push },
    }));

  return (
    <div className="flex flex-col gap-3" data-auto-alerts>
      <p className="text-muted-foreground text-sm">
        {m.coach_auto_alerts_intro()}{' '}
        <a
          href={MONITORING_METHOD_URL}
          target="_blank"
          rel="noreferrer"
          className="text-foreground inline-flex items-center gap-1 underline underline-offset-2"
        >
          {m.monitoring_method_link()}
          <ExternalLink className="size-3" aria-hidden />
        </a>
      </p>
      <FeatureGate
        feature={Feature.COACH_AUTO_ALERTS}
        place="coach_auto_alerts"
      >
        <ul className="divide-y rounded-xl border">
          {switches.map(({ key, label, rule }) => {
            const id = `auto-alert-${key}`;
            return (
              <li
                key={key}
                className="flex min-h-11 items-center justify-between gap-3 px-3 py-2"
              >
                <label htmlFor={id} className="min-w-0 text-sm">
                  <span className="block font-medium">{label}</span>
                  <span className="text-muted-foreground block">{rule}</span>
                </label>
                <Switch
                  id={id}
                  checked={autoAlertEnabled(autoAlerts, key)}
                  onCheckedChange={(checked) => setMetric(key, checked)}
                />
              </li>
            );
          })}
        </ul>
        <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl border px-3 py-2">
          <label htmlFor="auto-alert-push" className="min-w-0 text-sm">
            <span className="block font-medium">
              {m.coach_auto_alerts_push()}
            </span>
            <span className="text-muted-foreground block">
              {m.coach_auto_alerts_push_description()}
            </span>
          </label>
          <Switch
            id="auto-alert-push"
            checked={autoAlerts.push}
            onCheckedChange={setPush}
          />
        </div>
      </FeatureGate>
    </div>
  );
}
