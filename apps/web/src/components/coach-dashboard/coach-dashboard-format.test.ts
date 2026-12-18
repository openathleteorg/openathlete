import { describe, expect, it, vi } from 'vitest';

import {
  alertText,
  columnLabel,
  formTone,
  formatCustomValue,
  signalDetail,
} from './coach-dashboard-format';

vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      get: (_, key) => (params?: object) =>
        `${String(key)}${params ? JSON.stringify(params) : ''}`,
    },
  ),
}));

describe('coach dashboard', () => {
  it('words each alert', () => {
    // Pain is stored from 0 to 1 and read out of 10
    expect(alertText({ type: 'pain', location: 'knee', painScore: 0.6 })).toBe(
      'coach_alert_pain{"location":"knee","score":6}',
    );
    expect(alertText({ type: 'inactive', days: 12 })).toBe(
      'coach_alert_inactive{"days":12}',
    );
    expect(alertText({ type: 'inactive', days: null })).toBe(
      'coach_alert_never_active',
    );
    expect(alertText({ type: 'not_connected', remindedAt: null })).toBe(
      'coach_alert_not_connected',
    );
  });

  it('reads the form on the zones of the training status', () => {
    expect(formTone(-25)).toBe('tired');
    // The API's threshold (-20), not the former -10
    expect(formTone(-15)).toBe('ready');
    expect(formTone(0)).toBe('ready');
    expect(formTone(30)).toBe('detraining');
  });
});

describe('readiness signals', () => {
  const signal = {
    kind: 'hrv' as const,
    level: 'alert' as const,
    since: '2026-12-08',
    current: 52,
    low: 58,
    high: 66,
    unit: 'ms',
    metricType: 'HRV_LAST_NIGHT_AVG',
    acknowledged: false,
    recent: [],
  };

  it('gives the value against the norm, the unit once', () => {
    expect(signalDetail(signal, 'METRIC')).toBe(
      'readiness_value_norm{"value":"52 ms","low":"58","high":"66 ms"}',
    );
  });

  it('keeps hours and minutes whole for sleep', () => {
    expect(
      signalDetail(
        {
          ...signal,
          kind: 'sleep',
          metricType: 'SLEEP_DURATION',
          current: 5.5,
          low: 6.8,
          high: 8,
          unit: 'h',
        },
        'METRIC',
      ),
    ).toBe(
      'readiness_value_norm{"value":"5 h 30","low":"6 h 48","high":"8 h 00"}',
    );
  });

  it('counts unanswered questionnaires and words the baseline alert', () => {
    expect(
      signalDetail(
        { ...signal, kind: 'questionnaire_missing', current: 0, high: 3 },
        'METRIC',
      ),
    ).toBe('readiness_questionnaire_count{"answered":0,"due":3}');
    expect(
      alertText({
        type: 'baseline',
        metricKey: 'HR_REST',
        kind: 'hr_rest',
        level: 'alert',
        current: 60,
        low: 48,
        high: 53,
        unit: 'bpm',
        since: '2026-12-08',
      }),
    ).toContain('coach_alert_baseline_above');
  });
});

describe('custom measures', () => {
  it('names a custom column after the measure', () => {
    expect(columnLabel('custom:4', { name: 'CMJ' })).toBe('CMJ');
  });

  it('formats a value with the decimals and unit of the measure', () => {
    expect(formatCustomValue(41.25, { decimals: 1, unit: 'cm' }, 'en')).toBe(
      '41.3 cm',
    );
    expect(formatCustomValue(3, { decimals: 0, unit: '' }, 'fr')).toBe('3');
    expect(formatCustomValue(4.1, { decimals: 2, unit: 's' }, 'fr')).toBe(
      '4,10 s',
    );
  });
});
