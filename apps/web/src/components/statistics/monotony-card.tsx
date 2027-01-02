import { useStatisticsLoadQuery } from '@/api/statistics';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateFnsLocale } from '@/utils/locales';
import { format, parseISO } from 'date-fns';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  XAxis,
  YAxis,
} from 'recharts';

import { SPORT_TYPE, SportGroup } from '@openathlete/shared';

import { Card, CardContent } from '../ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../ui/chart';
import { MetricTile } from '../ui/metric-tile';
import { MetricInfo } from './metric-info';
import {
  FOSTER_MONOTONY_REFERENCE,
  MonotonyReading,
  evolutionRows,
  monotonyReading,
  weekDays,
} from './monotony-data';
import { Period } from './statistics-period';

interface P {
  athleteId: number;
  period: Period | null;
  sport: SPORT_TYPE | null;
  group: SportGroup | null;
  enabled: boolean;
}

const COLORS = {
  load: 'var(--chart-5)',
  usual: 'var(--chart-1)',
  high: 'var(--status-watch)',
};

const READINGS: Record<MonotonyReading, () => string> = {
  'no-load': m.statistics_monotony_reading_no_load,
  even: m.statistics_monotony_reading_even,
  'high-both': m.statistics_monotony_reading_high_both,
  'high-monotony': m.statistics_monotony_reading_high_monotony,
  'high-strain': m.statistics_monotony_reading_high_strain,
  usual: m.statistics_monotony_reading_usual,
  new: m.statistics_monotony_reading_new,
};

/**
 * Foster's monotony and strain of each completed week, read against the
 * athlete's own weeks. Shares the load chart's query.
 */
export function MonotonyCard({ athleteId, period, sport, group, enabled }: P) {
  const locale = getDateFnsLocale(getLocale());
  const { data } = useStatisticsLoadQuery(
    {
      athleteId,
      from: period?.start ?? new Date(0),
      to: period?.end ?? new Date(0),
      sport: sport ?? undefined,
      group: group ?? undefined,
    },
    enabled && !!period,
  );
  // Older APIs send no weeks
  const weeks = data?.weeks ?? [];
  const week = weeks.at(-1);
  if (!week) return null;

  const numberFormat = new Intl.NumberFormat(getLocale(), {
    maximumFractionDigits: 2,
  });
  const show = (value: number | null) =>
    value === null ? '–' : numberFormat.format(value);
  const rows = evolutionRows(weeks);
  const tickWeek = (start: string) =>
    format(parseISO(start), 'dd MMM', { locale });
  const tooltip = (
    <ChartTooltip
      content={
        <ChartTooltipContent
          labelFormatter={(_, payload) => {
            const start = payload?.[0]?.payload?.start;
            return typeof start === 'string'
              ? m.statistics_monotony_week({ date: tickWeek(start) })
              : '';
          }}
        />
      }
    />
  );

  const evolution = (
    key: 'monotony' | 'strain',
    label: string,
    reference?: number,
  ) => (
    <div className="space-y-2" data-monotony-evolution={key}>
      <p className="flex items-center gap-1 text-sm text-muted-foreground">
        {label} <MetricInfo metric={key} />
      </p>
      <ChartContainer
        config={{
          [key]: { label, color: COLORS.usual },
          [`${key}High`]: {
            label: `${label} · ${m.statistics_monotony_high()}`,
            color: COLORS.high,
          },
        }}
        className="h-[140px] w-full"
      >
        <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="start"
            tickFormatter={tickWeek}
            tick={{ fontSize: 11 }}
            minTickGap={24}
          />
          <YAxis
            width={40}
            tick={{ fontSize: 11 }}
            tickFormatter={(value: number) => numberFormat.format(value)}
          />
          {tooltip}
          {reference !== undefined && (
            <ReferenceLine
              y={reference}
              // Most weeks sit under Foster's 2: without this the line is cut off
              ifOverflow="extendDomain"
              stroke="var(--muted-foreground)"
              strokeDasharray="4 4"
              label={{
                value: m.statistics_monotony_reference({
                  value: numberFormat.format(reference),
                }),
                position: 'insideTopRight',
                fontSize: 10,
              }}
            />
          )}
          <Bar
            dataKey={key}
            stackId={key}
            fill={COLORS.usual}
            radius={[2, 2, 0, 0]}
            isAnimationActive={false}
          />
          <Bar
            dataKey={`${key}High`}
            stackId={key}
            fill={COLORS.high}
            radius={[2, 2, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ChartContainer>
    </div>
  );

  return (
    <Card className="gap-0 py-0" data-monotony-card>
      <CardContent className="space-y-4 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <p className="text-sm font-medium">{m.statistics_monotony_title()}</p>
          <p className="text-xs text-muted-foreground">
            {m.statistics_monotony_week({ date: tickWeek(week.start) })}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <MetricTile
            label={m.statistics_monotony()}
            value={show(week.monotony)}
          />
          <MetricTile label={m.statistics_strain()} value={show(week.strain)} />
          <MetricTile label={m.weekly_load()} value={show(week.load)} />
        </div>
        <p className="text-sm text-pretty" data-monotony-reading>
          {READINGS[monotonyReading(week)]()}
        </p>
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">{m.daily_load()}</p>
          <ChartContainer
            config={{ load: { label: m.daily_load(), color: COLORS.load } }}
            className="h-[120px] w-full"
          >
            <BarChart
              data={weekDays(week)}
              margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
            >
              <XAxis
                dataKey="date"
                tickFormatter={(date: string) =>
                  format(parseISO(date), 'EEEEEE', { locale })
                }
                tick={{ fontSize: 11 }}
                interval={0}
              />
              <YAxis
                width={40}
                tick={{ fontSize: 11 }}
                tickFormatter={(value: number) => numberFormat.format(value)}
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(_, payload) => {
                      const date = payload?.[0]?.payload?.date;
                      return typeof date === 'string'
                        ? format(parseISO(date), 'EEEE dd MMMM', { locale })
                        : '';
                    }}
                  />
                }
              />
              <Bar
                dataKey="load"
                fill={COLORS.load}
                radius={[2, 2, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ChartContainer>
        </div>
        {weeks.length > 1 && (
          <>
            {evolution(
              'monotony',
              m.statistics_monotony(),
              FOSTER_MONOTONY_REFERENCE,
            )}
            {evolution('strain', m.statistics_strain())}
          </>
        )}
      </CardContent>
    </Card>
  );
}
