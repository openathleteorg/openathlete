import { describe, expect, it } from 'vitest';

import {
  DEFAULT_COACH_DASHBOARD_COLUMNS,
  autoAlertEnabled,
  autoAlertsChanged,
  coachDashboardSettingsSchema,
  readCoachDashboardSettings,
} from './coach-dashboard-settings.dto';

describe('coach dashboard settings', () => {
  it('reads nothing as the defaults', () => {
    const settings = readCoachDashboardSettings(null);
    expect(settings.columns).toEqual(DEFAULT_COACH_DASHBOARD_COLUMNS);
    expect(settings.columns[0]).toBe('readiness');
    expect(settings.autoAlerts).toEqual({ metrics: {}, push: true });
    expect(settings.monitoringPanels.map((entry) => entry.panel)).toEqual([
      'load',
      'hrv',
      'hrRest',
      'sleep',
      'questionnaires',
      'body',
    ]);
  });

  it('adds the readiness column once, first, to settings saved before it', () => {
    const old = { columns: ['volume', 'form'] };
    expect(readCoachDashboardSettings(old).columns).toEqual([
      'readiness',
      'volume',
      'form',
    ]);
    // Saved again with version 2, a coach who removed it keeps it removed
    expect(
      readCoachDashboardSettings({ version: 2, columns: ['volume'] }).columns,
    ).toEqual(['volume']);
  });

  it('accepts custom measurements as columns, nothing else', () => {
    expect(
      readCoachDashboardSettings({
        version: 2,
        columns: ['volume', 'custom:12'],
      }).columns,
    ).toEqual(['volume', 'custom:12']);
    expect(
      coachDashboardSettingsSchema.safeParse({ columns: ['custom:x'] }).data
        ?.columns,
    ).toEqual(DEFAULT_COACH_DASHBOARD_COLUMNS);
  });

  it('keeps the default of an automatic alert the coach never touched', () => {
    const { autoAlerts } = readCoachDashboardSettings({
      version: 2,
      columns: ['volume'],
      autoAlerts: { metrics: { WEIGHT: true, HR_REST: false } },
    });
    expect(autoAlerts.push).toBe(true);
    expect(autoAlertEnabled(autoAlerts, 'HRV_LAST_NIGHT_AVG')).toBe(true);
    expect(autoAlertEnabled(autoAlerts, 'HR_REST')).toBe(false);
    expect(autoAlertEnabled(autoAlerts, 'WEIGHT')).toBe(true);
    expect(autoAlertEnabled(autoAlerts, 'BODY_FAT')).toBe(false);
  });

  it('drops a broken part without losing the rest', () => {
    const settings = readCoachDashboardSettings({
      version: 2,
      columns: ['form'],
      autoAlerts: 'nonsense',
      monitoringPanels: [{ panel: 'sleep', hidden: true }],
    });
    expect(settings.columns).toEqual(['form']);
    expect(settings.autoAlerts.metrics).toEqual({});
    expect(settings.monitoringPanels[0]).toEqual({
      panel: 'sleep',
      hidden: true,
    });
    expect(settings.monitoringPanels).toHaveLength(6);
  });
});

describe('autoAlertsChanged', () => {
  const defaults = { metrics: {}, push: true };
  it('ignores the push switch and explicit defaults', () => {
    expect(autoAlertsChanged(defaults, { metrics: {}, push: false })).toBe(
      false,
    );
    expect(
      autoAlertsChanged(defaults, { metrics: { HR_REST: true }, push: true }),
    ).toBe(false);
  });
  it('sees a metric turned on or off', () => {
    expect(
      autoAlertsChanged(defaults, { metrics: { HR_REST: false }, push: true }),
    ).toBe(true);
    expect(
      autoAlertsChanged(defaults, { metrics: { WEIGHT: true }, push: true }),
    ).toBe(true);
  });
});
