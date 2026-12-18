import { Language } from 'src/common/constants/languages.constant';

import { monitoringAlertNotification } from './monitoring-alert';

const hrv = {
  metricKey: 'HRV_LAST_NIGHT_AVG',
  current: 52.4,
  low: 58,
  high: 66.2,
  unit: 'ms',
  decimals: 0,
  since: '2026-12-08',
  today: '2026-12-10',
};

describe('automatic alert push', () => {
  it('says what left the norm, since when, and the figures', () => {
    expect(monitoringAlertNotification(Language.FR, 'Léa', hrv)).toEqual({
      title: 'Léa',
      body: 'HRV Moy (Nuit) sous sa norme depuis 3 jours (52 ms, norme 58–66 ms)',
    });
    expect(
      monitoringAlertNotification(Language.EN, 'Léa', {
        ...hrv,
        metricKey: 'HR_REST',
        current: 58,
        low: 48,
        high: 52,
        unit: 'bpm',
        since: '2026-12-10',
      }).body,
    ).toMatch(/above their norm today \(58 bpm, norm 48–52 bpm\)$/);
  });

  it('writes sleep in hours and minutes, and a custom name as is', () => {
    expect(
      monitoringAlertNotification(Language.EN, 'Léa', {
        ...hrv,
        metricKey: 'SLEEP_DURATION',
        current: 5.83,
        low: 7.17,
        high: 7.83,
        unit: 'h',
      }).body,
    ).toContain('(5 h 50, norm 7 h 10–7 h 50)');
    expect(
      monitoringAlertNotification(Language.DE, 'Léa', {
        ...hrv,
        metricKey: 'custom:4',
        label: 'CMJ',
        unit: 'cm',
      }).body,
    ).toMatch(/^CMJ seit 3 Tagen unter der Norm/);
  });

  it('has a text in every language', () => {
    const bodies = Object.values(Language).map(
      (language) => monitoringAlertNotification(language, 'Léa', hrv).body,
    );
    expect(new Set(bodies).size).toBe(Object.values(Language).length);
  });
});
