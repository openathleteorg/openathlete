import {
  METRIC_TYPE,
  MonitoringPanel,
  MonitoringSeriesDto,
  MonitoringViewDto,
  UnitSystem,
  metricToDisplay,
  parseCustomMetricKey,
} from '@openathlete/shared';

/** The built-in metrics each panel charts; custom measures join the body */
export const PANEL_METRICS: Record<MonitoringPanel, METRIC_TYPE[]> = {
  load: [],
  hrv: [METRIC_TYPE.HRV_LAST_NIGHT_AVG],
  hrRest: [METRIC_TYPE.HR_REST],
  sleep: [METRIC_TYPE.SLEEP_DURATION, METRIC_TYPE.SLEEP_SCORE],
  questionnaires: [METRIC_TYPE.HOOPER_INDEX],
  body: [METRIC_TYPE.WEIGHT, METRIC_TYPE.BODY_FAT],
};

/** The series a panel shows, in its order; `customKeys` empty: every one */
export function panelSeries(
  panel: MonitoringPanel,
  series: MonitoringSeriesDto[],
  customKeys: string[],
): MonitoringSeriesDto[] {
  const builtIn = PANEL_METRICS[panel].flatMap(
    (type) => series.find((entry) => entry.key === type) ?? [],
  );
  if (panel !== 'body') return builtIn;
  const custom = series.filter(
    (entry) =>
      parseCustomMetricKey(entry.key) !== null &&
      (!customKeys.length || customKeys.includes(entry.key)),
  );
  return [...builtIn, ...custom];
}

/** A value in the coach's units: built-in metrics convert, custom ones not */
export const toDisplay = (
  key: string,
  value: number,
  unitSystem: UnitSystem,
) =>
  parseCustomMetricKey(key) !== null
    ? value
    : metricToDisplay(key as METRIC_TYPE, value, unitSystem);

const round = (value: number, decimals = 2) =>
  Math.round(value * 10 ** decimals) / 10 ** decimals;

/**
 * Day by day, one column per value: what a coach takes to a spreadsheet.
 * Numbers keep a point, the decimal separator every spreadsheet reads.
 */
export function monitoringCsvRows(
  view: Pick<MonitoringViewDto, 'from' | 'to' | 'today' | 'load' | 'series'>,
  unitSystem: UnitSystem,
): (string | number | null)[][] {
  const last = view.to < view.today ? view.to : view.today;
  const rows: (string | number | null)[][] = [];
  for (
    let time = Date.parse(`${view.from}T00:00:00Z`);
    time <= Date.parse(`${last}T00:00:00Z`);
    time += 86_400_000
  ) {
    const day = new Date(time).toISOString().slice(0, 10);
    const load = view.load.find((entry) => entry.day === day);
    rows.push([
      day,
      load?.load ?? null,
      load?.ctl ?? null,
      load?.atl ?? null,
      load?.tsb ?? null,
      ...view.series.map((series) => {
        const point = series.points.find((entry) => entry.day === day);
        return point
          ? round(toDisplay(series.key, point.value, unitSystem))
          : null;
      }),
    ]);
  }
  return rows;
}
