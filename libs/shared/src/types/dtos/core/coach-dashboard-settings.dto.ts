import { z } from 'zod';

import {
  DEFAULT_AUTO_ALERT_METRICS,
  MONITORED_METRIC_TYPES,
} from '../../../utils/monitoring/metric-profile';
import { DASHBOARD_METRIC_TYPES } from './coach-dashboard.dto';

/** The built-in columns a coach can show in the dashboard table, in order */
export const COACH_DASHBOARD_COLUMNS = [
  'readiness',
  'sessions',
  'volume',
  'distance',
  'form',
  'rpe',
  'lastActivity',
  'questionnaires',
  ...DASHBOARD_METRIC_TYPES,
] as const;
export type BuiltInDashboardColumn = (typeof COACH_DASHBOARD_COLUMNS)[number];

/** A coach's own measurement: custom:<id> */
export const CUSTOM_METRIC_KEY = /^custom:\d+$/;
export type CustomMetricColumn = `custom:${number}`;
export type CoachDashboardColumn = BuiltInDashboardColumn | CustomMetricColumn;

export const coachDashboardColumnSchema = z.union([
  z.enum(COACH_DASHBOARD_COLUMNS),
  z
    .string()
    .regex(CUSTOM_METRIC_KEY)
    .transform((value) => value as CustomMetricColumn),
]);

export const isCustomColumn = (
  column: CoachDashboardColumn,
): column is CustomMetricColumn => CUSTOM_METRIC_KEY.test(column);

export const DEFAULT_COACH_DASHBOARD_COLUMNS: CoachDashboardColumn[] = [
  'readiness',
  'sessions',
  'volume',
  'form',
  'lastActivity',
];

/** Columns of a dashboard, and custom measurements, at most */
const MAX_COLUMNS = 40;

/** A metric type of the monitoring, or custom:<id> */
const monitoredKeySchema = z.union([
  z.enum(MONITORED_METRIC_TYPES as [string, ...string[]]),
  z.string().regex(CUSTOM_METRIC_KEY),
]);

/**
 * Automatic alerts on each athlete's norm: which metrics, and whether they
 * push. A metric left out keeps its default (DEFAULT_AUTO_ALERT_METRICS).
 */
export const autoAlertSettingsSchema = z.object({
  metrics: z.record(monitoredKeySchema, z.boolean()).default({}),
  /** Off: alerts still show in the app, without a push */
  push: z.boolean().default(true),
});
export type AutoAlertSettings = z.infer<typeof autoAlertSettingsSchema>;

/** A saved selection of the bulk entry ("Monday weigh-in") */
export const measurePresetSchema = z.object({
  name: z.string().trim().min(1).max(60),
  /** A group id from the group filter, or none for chosen athletes */
  group: z.string().max(60).nullable().default(null),
  athleteIds: z.array(z.number().int()).max(200).default([]),
  keys: z.array(z.string().max(40)).min(1).max(10),
});
export type MeasurePreset = z.infer<typeof measurePresetSchema>;

export const MONITORING_PANELS = [
  'load',
  'hrv',
  'hrRest',
  'sleep',
  'questionnaires',
  'body',
] as const;
export type MonitoringPanel = (typeof MONITORING_PANELS)[number];

export const monitoringPanelSettingSchema = z.object({
  panel: z.enum(MONITORING_PANELS),
  hidden: z.boolean().default(false),
});

/** Settings written today; older ones are read and upgraded */
export const COACH_DASHBOARD_SETTINGS_VERSION = 2;

/**
 * How a coach set up their dashboard and monitoring, kept with their account
 * so it follows them across devices. A value from an older version, or
 * none, still reads as a full one.
 */
export const coachDashboardSettingsSchema = z.object({
  version: z.number().int().optional(),
  columns: z
    .array(coachDashboardColumnSchema)
    .max(MAX_COLUMNS)
    .catch(DEFAULT_COACH_DASHBOARD_COLUMNS),
  autoAlerts: autoAlertSettingsSchema.optional().catch(undefined),
  measurePresets: z
    .array(measurePresetSchema)
    .max(20)
    .optional()
    .catch(undefined),
  /** The custom measurements the monitoring view's body panel shows */
  monitoringCustomKeys: z
    .array(z.string().regex(CUSTOM_METRIC_KEY))
    .max(10)
    .optional()
    .catch(undefined),
  monitoringPanels: z
    .array(monitoringPanelSettingSchema)
    .max(MONITORING_PANELS.length)
    .optional()
    .catch(undefined),
});
export type CoachDashboardSettingsInput = z.input<
  typeof coachDashboardSettingsSchema
>;

// A type, not an interface: it is saved in a JSON column
export type CoachDashboardSettings = {
  version: number;
  columns: CoachDashboardColumn[];
  autoAlerts: AutoAlertSettings;
  measurePresets: MeasurePreset[];
  monitoringCustomKeys: string[];
  monitoringPanels: { panel: MonitoringPanel; hidden: boolean }[];
};

const DEFAULT_PANELS = MONITORING_PANELS.map((panel) => ({
  panel,
  hidden: false,
}));

export function readCoachDashboardSettings(
  value: unknown,
): CoachDashboardSettings {
  const parsed = coachDashboardSettingsSchema.safeParse(
    value && typeof value === 'object' ? value : {},
  );
  const data = parsed.success ? parsed.data : null;
  let columns: CoachDashboardColumn[] = data?.columns?.length
    ? [...new Set(data.columns)]
    : DEFAULT_COACH_DASHBOARD_COLUMNS;
  // Version 2 brought the readiness column: added once, first, to the
  // columns a coach chose before it existed
  const stored = value as { version?: number; columns?: unknown } | null;
  if (
    data &&
    Array.isArray(stored?.columns) &&
    (stored.version ?? 1) < 2 &&
    !columns.includes('readiness')
  ) {
    columns = ['readiness', ...columns];
  }
  // Every panel once, in the coach's order, then any the coach never saw
  const panels = data?.monitoringPanels ?? [];
  const seen = new Set(panels.map((entry) => entry.panel));
  return {
    version: COACH_DASHBOARD_SETTINGS_VERSION,
    columns,
    autoAlerts: data?.autoAlerts ?? { metrics: {}, push: true },
    measurePresets: data?.measurePresets ?? [],
    monitoringCustomKeys: data?.monitoringCustomKeys ?? [],
    monitoringPanels: [
      ...panels.filter(
        (entry, index) =>
          panels.findIndex((other) => other.panel === entry.panel) === index,
      ),
      ...DEFAULT_PANELS.filter((entry) => !seen.has(entry.panel)),
    ],
  };
}

/** Whether a coach's automatic alerts follow a metric */
export const autoAlertEnabled = (settings: AutoAlertSettings, key: string) =>
  settings.metrics[key] ??
  (DEFAULT_AUTO_ALERT_METRICS as string[]).includes(key);

/** Whether a save changes which metrics alert (the push switch aside) */
export const autoAlertsChanged = (
  before: AutoAlertSettings,
  after: AutoAlertSettings,
) =>
  [
    ...new Set([
      ...DEFAULT_AUTO_ALERT_METRICS,
      ...Object.keys(before.metrics),
      ...Object.keys(after.metrics),
    ]),
  ].some(
    (key) => autoAlertEnabled(before, key) !== autoAlertEnabled(after, key),
  );
