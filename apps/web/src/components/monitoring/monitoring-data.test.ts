import { describe, expect, it } from 'vitest';

import { MonitoringSeriesDto } from '@openathlete/shared';

import { monitoringCsvRows, panelSeries } from './monitoring-data';

const series = (key: string): MonitoringSeriesDto => ({
  key,
  label: null,
  unit: null,
  decimals: null,
  direction: 'neutral',
  points: [{ day: '2026-12-02', value: 60 }],
  band: [],
});

describe('panelSeries', () => {
  it('puts the coach’s chosen measures after the body metrics', () => {
    const all = [series('custom:2'), series('WEIGHT'), series('custom:3')];
    expect(panelSeries('body', all, []).map((s) => s.key)).toEqual([
      'WEIGHT',
      'custom:2',
      'custom:3',
    ]);
    expect(panelSeries('body', all, ['custom:3']).map((s) => s.key)).toEqual([
      'WEIGHT',
      'custom:3',
    ]);
    expect(panelSeries('hrv', all, [])).toEqual([]);
  });
});

describe('monitoringCsvRows', () => {
  it('writes a row per day up to today, in the coach’s units', () => {
    const rows = monitoringCsvRows(
      {
        from: '2026-12-01',
        to: '2026-12-07',
        today: '2026-12-02',
        load: [{ day: '2026-12-01', load: 80, ctl: 40, atl: 50, tsb: -10 }],
        series: [series('WEIGHT')],
      },
      'IMPERIAL',
    );
    expect(rows).toEqual([
      ['2026-12-01', 80, 40, 50, -10, null],
      ['2026-12-02', null, null, null, null, 132.28],
    ]);
  });
});
