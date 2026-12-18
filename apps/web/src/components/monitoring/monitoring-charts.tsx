import { ChartContainer, ChartTooltip } from '@/components/ui/chart';
import { m } from '@/paraglide/messages';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
} from 'recharts';

import { MonitoringLoadDay } from '@openathlete/shared';

const DAY_MS = 86_400_000;
const dayNumber = (day: string) =>
  Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const dayOf = (number: number) =>
  new Date(number * DAY_MS).toISOString().slice(0, 10);

/** Every chart of the view shares its days: hovering one shows them all */
const SYNC_ID = 'monitoring';

interface Axis {
  first: string;
  last: string;
  dateLabel: (day: string) => string;
}

const xAxis = ({ first, last, dateLabel }: Axis) => (
  <XAxis
    dataKey="dayNumber"
    type="number"
    domain={[dayNumber(first), dayNumber(last)]}
    tickFormatter={(value: number) => dateLabel(dayOf(value))}
    tickLine={false}
    axisLine={false}
    tickMargin={8}
    minTickGap={40}
    tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
  />
);

interface TooltipRow {
  day: string;
  label: string;
}

function DayTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: TooltipRow }[];
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="bg-background rounded-lg border px-2.5 py-1.5 text-xs tabular-nums shadow-sm">
      {row.label}
    </div>
  );
}

export interface MetricChartPoint {
  day: string;
  value: number | null;
  band: [number, number] | null;
}

/** One value day by day, over the athlete's usual band of each day */
export function MonitoringMetricChart({
  name,
  points,
  format,
  formatTick,
  integers = false,
  axis,
}: {
  name: string;
  points: MetricChartPoint[];
  /** A value with its unit, for the tooltip */
  format: (value: number) => string;
  /** A value alone, for the axis: the unit is in the panel's heading */
  formatTick: (value: number) => string;
  /** A measure kept without decimals gets whole ticks only */
  integers?: boolean;
  axis: Axis;
}) {
  const rows = points.map((point) => ({
    ...point,
    dayNumber: dayNumber(point.day),
    label: [
      axis.dateLabel(point.day),
      point.value !== null ? format(point.value) : null,
      point.band
        ? `${m.monitoring_usual_range()} ${format(point.band[0])} – ${format(point.band[1])}`
        : null,
    ]
      .filter(Boolean)
      .join(' · '),
  }));
  return (
    <ChartContainer
      config={{ value: { label: name } }}
      className="h-36 w-full md:h-40"
      role="img"
      aria-label={m.monitoring_chart_label({ name })}
    >
      <ComposedChart
        data={rows}
        syncId={SYNC_ID}
        syncMethod="value"
        margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
      >
        <CartesianGrid vertical={false} stroke="var(--border)" />
        {xAxis(axis)}
        <YAxis
          type="number"
          domain={['auto', 'auto']}
          allowDecimals={!integers}
          tickFormatter={(value: number) => formatTick(value)}
          tickLine={false}
          axisLine={false}
          width={44}
          tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
        />
        <ChartTooltip
          cursor={{ stroke: 'var(--border)' }}
          content={<DayTooltip />}
        />
        <Area
          dataKey="band"
          fill="var(--chart-2)"
          fillOpacity={0.14}
          stroke="none"
          connectNulls
          isAnimationActive={false}
          activeDot={false}
        />
        <Line
          dataKey="value"
          stroke="var(--chart-2)"
          strokeWidth={1.5}
          connectNulls
          dot={{ r: 2.5, fill: 'var(--chart-2)', stroke: 'none' }}
          activeDot={{ r: 4, fill: 'var(--chart-2)', stroke: 'none' }}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ChartContainer>
  );
}

function LegendItem({
  swatch,
  children,
}: {
  swatch: string;
  children: React.ReactNode;
}) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className={swatch} />
      {children}
    </span>
  );
}

/** What the marks of the charts mean, once above them */
export function MonitoringLegend({ load = false }: { load?: boolean }) {
  return (
    <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs print-color-exact">
      {load ? (
        <>
          <LegendItem swatch="inline-block size-2.5 rounded-sm bg-[var(--chart-1)] opacity-60">
            {m.load()}
          </LegendItem>
          <LegendItem swatch="inline-block h-0.5 w-4 bg-[var(--chart-2)]">
            {m.monitoring_fitness()}
          </LegendItem>
          <LegendItem swatch="inline-block w-4 border-t-2 border-dashed border-[var(--chart-4)]">
            {m.monitoring_form()}
          </LegendItem>
        </>
      ) : (
        <LegendItem swatch="inline-block h-2.5 w-4 rounded-sm bg-[var(--chart-2)] opacity-20">
          {m.monitoring_usual_range()}
        </LegendItem>
      )}
    </div>
  );
}

/** The day's load in bars, fitness and form in lines */
export function MonitoringLoadChart({
  load,
  axis,
  formatNumber,
}: {
  load: MonitoringLoadDay[];
  axis: Axis;
  formatNumber: (value: number) => string;
}) {
  const rows = load.map((day) => ({
    ...day,
    dayNumber: dayNumber(day.day),
    label: [
      axis.dateLabel(day.day),
      `${m.load()} ${formatNumber(day.load)}`,
      `${m.monitoring_fitness()} ${formatNumber(day.ctl)}`,
      `${m.monitoring_form()} ${formatNumber(day.tsb)}`,
    ].join(' · '),
  }));
  return (
    <ChartContainer
      config={{
        load: { label: m.load() },
        ctl: { label: m.monitoring_fitness() },
        tsb: { label: m.monitoring_form() },
      }}
      className="h-44 w-full md:h-52"
      role="img"
      aria-label={m.monitoring_load_chart_label()}
    >
      <ComposedChart
        data={rows}
        syncId={SYNC_ID}
        syncMethod="value"
        margin={{ top: 6, right: 0, left: 0, bottom: 0 }}
      >
        <CartesianGrid vertical={false} stroke="var(--border)" />
        {xAxis(axis)}
        <YAxis
          yAxisId="load"
          tickLine={false}
          axisLine={false}
          width={40}
          tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
        />
        <YAxis
          yAxisId="form"
          orientation="right"
          tickLine={false}
          axisLine={false}
          width={36}
          tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
        />
        <ChartTooltip
          cursor={{ fill: 'var(--muted)', fillOpacity: 0.4 }}
          content={<DayTooltip />}
        />
        <Bar
          yAxisId="load"
          dataKey="load"
          fill="var(--chart-1)"
          fillOpacity={0.55}
          radius={[2, 2, 0, 0]}
          isAnimationActive={false}
        />
        <Line
          yAxisId="load"
          dataKey="ctl"
          stroke="var(--chart-2)"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
        <Line
          yAxisId="form"
          dataKey="tsb"
          stroke="var(--chart-4)"
          strokeWidth={1.5}
          strokeDasharray="4 3"
          dot={false}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ChartContainer>
  );
}
