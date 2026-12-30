import { useMonitoringViewQuery } from '@/api/coach';
import { useCustomMetricsQuery } from '@/api/custom-metric';
import { useCoachDashboardSettings } from '@/components/coach-dashboard/use-coach-dashboard-settings';
import { GarminAttribution } from '@/components/garmin-attribution/garmin-attribution';
import {
  formatMetricValue,
  hasOwnUnit,
} from '@/components/metrics/metric-stats';
import { useMetricDateLabel } from '@/components/metrics/metric-utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { PageTitle } from '@/components/ui/page-title';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAppBar } from '@/hooks/use-app-bar';
import { useSetPageActions } from '@/hooks/use-page-actions';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getPath } from '@/routes/paths';
import { downloadFile, toCsv } from '@/utils/csv';
import { metricTypeLabelMap } from '@/utils/label-map/core/metric-type.label-map';
import { getMetricUnit } from '@/utils/metric-unit';
import { cn } from '@/utils/shadcn';
import { format, subDays } from 'date-fns';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Download,
  LayoutList,
  Printer,
} from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import {
  METRIC_TYPE,
  MonitoringPanel,
  MonitoringSeriesDto,
  customMetricKey,
  isoWeekOf,
  monitoringWeeks,
  parseCustomMetricKey,
} from '@openathlete/shared';

import {
  MonitoringLegend,
  MonitoringLoadChart,
  MonitoringMetricChart,
} from './monitoring-charts';
import { monitoringCsvRows, panelSeries, toDisplay } from './monitoring-data';

const RANGES = [4, 8, 12] as const;

const PANEL_LABELS: Record<MonitoringPanel, () => string> = {
  load: m.monitoring_panel_load,
  hrv: m.monitoring_panel_hrv,
  hrRest: m.monitoring_panel_hr_rest,
  sleep: m.monitoring_panel_sleep,
  questionnaires: m.monitoring_panel_questionnaires,
  body: m.monitoring_panel_body,
};

export function MonitoringView({ athleteId }: { athleteId: number }) {
  const { unitSystem } = useUnits();
  const locale = getLocale();
  const dateLabel = useMetricDateLabel();
  const [params, setParams] = useSearchParams();
  const weeks =
    RANGES.find((value) => value === Number(params.get('weeks'))) ?? 8;
  const to = format(new Date(), 'yyyy-MM-dd');
  const from = format(subDays(new Date(), weeks * 7 - 1), 'yyyy-MM-dd');
  const {
    data: view,
    isLoading,
    isError,
  } = useMonitoringViewQuery(athleteId, from, to);
  const { settings, updateSettings } = useCoachDashboardSettings();
  const { data: customMetrics = [] } = useCustomMetricsQuery();
  const name = view
    ? `${view.firstName ?? ''} ${view.lastName ?? ''}`.trim()
    : '';
  const appBar = useMemo(
    () => ({ title: m.monitoring_title(), subtitle: name, back: true }),
    [name],
  );
  useAppBar(appBar);

  const number = (value: number, digits = 1) =>
    value.toLocaleString(locale, { maximumFractionDigits: digits });
  const seriesName = (series: MonitoringSeriesDto) =>
    series.label ?? metricTypeLabelMap[series.key as METRIC_TYPE] ?? series.key;
  const seriesUnit = (series: MonitoringSeriesDto) => {
    if (parseCustomMetricKey(series.key) !== null) return series.unit ?? '';
    const type = series.key as METRIC_TYPE;
    // Durations read 8 h 09 in a tooltip; the axis and headings say hours
    return hasOwnUnit(type) ? 'h' : getMetricUnit(type, unitSystem);
  };
  /** A value already in the coach's units, with its unit */
  const formatter = (series: MonitoringSeriesDto) => (value: number) => {
    const type = series.key as METRIC_TYPE;
    if (parseCustomMetricKey(series.key) === null && hasOwnUnit(type)) {
      return formatMetricValue(type, value, 'METRIC');
    }
    const digits = series.decimals ?? (Math.abs(value) >= 100 ? 0 : 1);
    const unit = seriesUnit(series);
    return `${value.toLocaleString(locale, { maximumFractionDigits: digits })}${unit ? ` ${unit}` : ''}`;
  };

  const tickFormatter = (series: MonitoringSeriesDto) => (value: number) =>
    number(value, series.decimals ?? 1);

  const last = view ? (view.to < view.today ? view.to : view.today) : to;
  const axis = { first: from, last, dateLabel };
  const panels = settings.monitoringPanels.filter((entry) => !entry.hidden);
  const shown = (panel: MonitoringPanel) =>
    view ? panelSeries(panel, view.series, settings.monitoringCustomKeys) : [];
  const tableSeries = panels.flatMap((entry) => shown(entry.panel));
  const rows = view ? monitoringWeeks(view) : [];

  const pointsOf = (series: MonitoringSeriesDto) => {
    const band = new Map(series.band.map((point) => [point.day, point]));
    const values = new Map(series.points.map((point) => [point.day, point]));
    const days = [...new Set([...band.keys(), ...values.keys()])].sort();
    return days.map((day) => {
      const point = values.get(day);
      const usual = band.get(day);
      return {
        day,
        value: point ? toDisplay(series.key, point.value, unitSystem) : null,
        band: usual
          ? ([
              toDisplay(series.key, usual.low, unitSystem),
              toDisplay(series.key, usual.high, unitSystem),
            ] as [number, number])
          : null,
      };
    });
  };

  const exportCsv = () => {
    if (!view) return;
    const header = [
      'date',
      'load',
      'ctl',
      'atl',
      'tsb',
      ...view.series.map((series) => {
        const unit = seriesUnit(series);
        return unit ? `${seriesName(series)} (${unit})` : seriesName(series);
      }),
    ];
    downloadFile(
      `monitoring-${name.replace(/\s+/g, '-').toLowerCase() || athleteId}-${view.from}-${last}.csv`,
      new Blob([toCsv(header, monitoringCsvRows(view, unitSystem))], {
        type: 'text/csv;charset=utf-8',
      }),
    );
  };

  const movePanel = (panel: MonitoringPanel, by: -1 | 1) =>
    updateSettings((current) => {
      const list = [...current.monitoringPanels];
      const index = list.findIndex((entry) => entry.panel === panel);
      const target = index + by;
      if (target < 0 || target >= list.length) return current;
      [list[index], list[target]] = [list[target], list[index]];
      return { ...current, monitoringPanels: list };
    });
  const togglePanel = (panel: MonitoringPanel) =>
    updateSettings((current) => ({
      ...current,
      monitoringPanels: current.monitoringPanels.map((entry) =>
        entry.panel === panel ? { ...entry, hidden: !entry.hidden } : entry,
      ),
    }));
  const activeCustom = customMetrics.filter((metric) => !metric.archived);
  const toggleCustom = (key: string) =>
    updateSettings((current) => {
      // Nothing chosen means every measure: the first choice starts from them
      const chosen = current.monitoringCustomKeys.length
        ? current.monitoringCustomKeys
        : activeCustom.map((metric) => customMetricKey(metric.customMetricId));
      const next = chosen.includes(key)
        ? chosen.filter((other) => other !== key)
        : [...chosen, key];
      return { ...current, monitoringCustomKeys: next.slice(0, 10) };
    });
  const customShown = (key: string) =>
    !settings.monitoringCustomKeys.length ||
    settings.monitoringCustomKeys.includes(key);

  // In the bar's menu on a phone, where the charts take the screen
  const exportRef = useRef(exportCsv);
  useEffect(() => {
    exportRef.current = exportCsv;
  });
  const actions = useMemo(
    () =>
      name
        ? [
            {
              label: m.monitoring_export_csv(),
              icon: Download,
              onClick: () => exportRef.current(),
            },
            {
              label: m.monitoring_print(),
              icon: Printer,
              onClick: () => window.print(),
            },
          ]
        : undefined,
    [name],
  );
  useSetPageActions(actions);

  return (
    <div className="flex flex-col gap-4 p-4 md:p-6" data-monitoring-view>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Button
            variant="ghost"
            size="sm"
            className="no-print -ml-2 hidden md:inline-flex"
            asChild
          >
            <Link to={getPath(['dashboard', 'coach'])}>
              <ArrowLeft className="h-4 w-4" />
              {m.coach_dashboard()}
            </Link>
          </Button>
          <PageTitle desktopOnly>
            {m.monitoring_title()}
            {name && ` · ${name}`}
          </PageTitle>
          {name && (
            <p className="text-muted-foreground">
              {m.monitoring_subtitle({ name })}
            </p>
          )}
          <p className="print-only hidden text-sm">
            {dateLabel(from)} – {dateLabel(last)}
          </p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          <Tabs
            value={String(weeks)}
            onValueChange={(value) =>
              setParams(
                (current) => {
                  current.set('weeks', value);
                  return current;
                },
                { replace: true },
              )
            }
          >
            <TabsList aria-label={m.monitoring_range()} data-monitoring-range>
              {RANGES.map((value) => (
                <TabsTrigger key={value} value={String(value)}>
                  {m.monitoring_weeks({ count: value })}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" data-monitoring-panels>
                <LayoutList className="h-4 w-4" />
                {m.monitoring_panels()}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 space-y-1">
              {settings.monitoringPanels.map((entry, index) => {
                const label = PANEL_LABELS[entry.panel]();
                return (
                  <div key={entry.panel} className="flex items-center gap-1">
                    <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 text-sm">
                      <Checkbox
                        checked={!entry.hidden}
                        onCheckedChange={() => togglePanel(entry.panel)}
                        aria-label={m.monitoring_show_panel({ name: label })}
                      />
                      {label}
                    </label>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11 md:size-9"
                      disabled={index === 0}
                      aria-label={m.monitoring_move_up({ name: label })}
                      onClick={() => movePanel(entry.panel, -1)}
                    >
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11 md:size-9"
                      disabled={index === settings.monitoringPanels.length - 1}
                      aria-label={m.monitoring_move_down({ name: label })}
                      onClick={() => movePanel(entry.panel, 1)}
                    >
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                  </div>
                );
              })}
              {activeCustom.length > 0 && (
                <div className="border-t pt-2">
                  <p className="text-muted-foreground mb-1 text-xs">
                    {m.monitoring_body_measures()}
                  </p>
                  {activeCustom.map((metric) => {
                    const key = customMetricKey(metric.customMetricId);
                    return (
                      <label
                        key={key}
                        className="flex min-h-11 cursor-pointer items-center gap-2 text-sm md:min-h-9"
                      >
                        <Checkbox
                          checked={customShown(key)}
                          onCheckedChange={() => toggleCustom(key)}
                        />
                        {metric.name}
                      </label>
                    );
                  })}
                </div>
              )}
            </PopoverContent>
          </Popover>
          <Button
            variant="outline"
            className="max-md:hidden"
            onClick={exportCsv}
            disabled={!view}
            data-monitoring-csv
          >
            <Download className="h-4 w-4" />
            {m.monitoring_export_csv()}
          </Button>
          <Button
            variant="outline"
            className="max-md:hidden"
            onClick={() => window.print()}
            disabled={!view}
          >
            <Printer className="h-4 w-4" />
            {m.monitoring_print()}
          </Button>
        </div>
      </div>

      {isError && (
        <p className="text-destructive text-sm">{m.monitoring_error()}</p>
      )}
      {isLoading && (
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-52 w-full" />
          ))}
        </div>
      )}

      {view && (
        <div className="grid items-start gap-4 lg:grid-cols-2 print:grid-cols-2">
          {panels.map(({ panel }) => {
            const series = shown(panel);
            return (
              <Card
                key={panel}
                className={cn(
                  'print-section gap-2 py-4',
                  series.length > 2 && 'lg:col-span-2 print:col-span-2',
                )}
                data-monitoring-panel={panel}
              >
                <CardHeader className="px-4">
                  <CardTitle className="text-base">
                    {PANEL_LABELS[panel]()}
                    {series.length === 1 && seriesUnit(series[0]) && (
                      <span className="text-muted-foreground font-normal">
                        {' '}
                        ({seriesUnit(series[0])})
                      </span>
                    )}
                  </CardTitle>
                  {(panel === 'load'
                    ? view.load.length > 0
                    : series.length > 0) && (
                    <MonitoringLegend load={panel === 'load'} />
                  )}
                </CardHeader>
                <CardContent
                  className={cn(
                    'grid gap-3 px-4',
                    series.length > 2 && 'lg:grid-cols-2 print:grid-cols-2',
                  )}
                >
                  {panel === 'load' ? (
                    view.load.length ? (
                      <MonitoringLoadChart
                        load={view.load}
                        axis={axis}
                        formatNumber={(value) => number(value, 0)}
                      />
                    ) : (
                      <p className="text-muted-foreground text-sm">
                        {m.monitoring_no_data()}
                      </p>
                    )
                  ) : series.length ? (
                    series.map((entry) => (
                      <div key={entry.key}>
                        {series.length > 1 && (
                          <p className="text-muted-foreground text-xs font-medium">
                            {seriesName(entry)}
                            {seriesUnit(entry) && ` (${seriesUnit(entry)})`}
                          </p>
                        )}
                        <MonitoringMetricChart
                          name={seriesName(entry)}
                          points={pointsOf(entry)}
                          format={formatter(entry)}
                          formatTick={tickFormatter(entry)}
                          integers={entry.decimals === 0}
                          axis={axis}
                        />
                      </div>
                    ))
                  ) : (
                    <p className="text-muted-foreground text-sm">
                      {m.monitoring_no_data()}
                    </p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {view && (
        <Card className="print-section gap-2 py-4">
          <CardHeader className="px-4">
            <CardTitle className="text-base">{m.monitoring_weekly()}</CardTitle>
            <p className="text-muted-foreground text-xs">
              {m.monitoring_weekly_note()}
            </p>
          </CardHeader>
          <CardContent className="px-0">
            <div className="overflow-x-auto">
              <table
                className="w-full text-sm tabular-nums"
                data-monitoring-weeks
              >
                <thead>
                  <tr className="text-muted-foreground border-b text-left text-xs">
                    <th scope="col" className="px-4 py-2 font-medium">
                      {m.monitoring_week()}
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      {m.load()}
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      {m.monitoring_form()}
                    </th>
                    {tableSeries.map((series) => (
                      <th
                        key={series.key}
                        scope="col"
                        className="px-3 py-2 text-right font-medium whitespace-nowrap"
                      >
                        {seriesName(series)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.week} className="border-b last:border-0">
                      <th
                        scope="row"
                        className="px-4 py-2 text-left font-normal whitespace-nowrap"
                      >
                        <span className="font-medium">
                          {isoWeekOf(row.start).slice(5)}
                        </span>
                        <span className="text-muted-foreground">
                          {' · '}
                          {dateLabel(row.start)}
                        </span>
                      </th>
                      <td className="px-3 py-2 text-right">
                        {number(row.load, 0)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {row.tsb === null ? '—' : number(row.tsb, 0)}
                      </td>
                      {tableSeries.map((series) => {
                        const value = row.values[series.key];
                        return (
                          <td
                            key={series.key}
                            className="px-3 py-2 text-right whitespace-nowrap"
                          >
                            {value === null || value === undefined
                              ? '—'
                              : formatter(series)(
                                  toDisplay(series.key, value, unitSystem),
                                )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <GarminAttribution athleteId={athleteId} />
    </div>
  );
}
