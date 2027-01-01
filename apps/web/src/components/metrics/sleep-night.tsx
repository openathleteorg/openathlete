import { useSleepNightQuery } from '@/api/metric';
import { GarminAttributionText } from '@/components/garmin-attribution/garmin-attribution';
import { Button } from '@/components/ui/button';
import { ChartContainer, ChartTooltip } from '@/components/ui/chart';
import { MetricTile } from '@/components/ui/metric-tile';
import { Skeleton } from '@/components/ui/skeleton';
import { m } from '@/paraglide/messages';
import { ChevronLeft, ChevronRight, Moon } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceDot,
  XAxis,
  YAxis,
} from 'recharts';

import type { SleepNightDto, SleepStage } from '@openathlete/shared';

import { useMetricDateLabel } from './metric-utils';
import { hourTicks, nightClock, summaryStageRows } from './sleep-night-utils';

const STAGES: { stage: SleepStage; color: string; label: () => string }[] = [
  { stage: 'DEEP', color: 'var(--chart-3)', label: m.sleep_stage_deep },
  { stage: 'LIGHT', color: 'var(--chart-2)', label: m.sleep_stage_light },
  { stage: 'REM', color: 'var(--chart-6)', label: m.sleep_stage_rem },
  { stage: 'AWAKE', color: 'var(--chart-4)', label: m.sleep_stage_awake },
];
const stageStyle = Object.fromEntries(STAGES.map((s) => [s.stage, s]));

function duration(seconds: number) {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`;
}

const round = (value: number | null) =>
  value === null ? '-' : String(Math.round(value));

/** "96 (80–100)" — an average with its recorded range, or just what exists.
 *  A range where both ends equal the average adds nothing and stays hidden. */
function range(avg: number | null, min: number | null, max: number | null) {
  if (avg === null && min === null && max === null) return null;
  const span =
    min !== null && max !== null && (min !== avg || max !== avg)
      ? ` (${min}–${max})`
      : '';
  return avg !== null ? `${avg}${span}` : `${min}–${max}`;
}

/** What the device's summary knew of the night — stage totals with their
 *  shares, SpO2, respiration, score — under the curve when the source sends
 *  no stage timeline to draw. Null fields stay hidden: a missing measurement
 *  is never a zero. */
function NightSummary({ night }: { night: SleepNightDto }) {
  const summary = night.summary;
  if (!summary) return null;

  const rows = summaryStageRows(summary);
  const spo2 = range(summary.spo2Avg, summary.spo2Min, summary.spo2Max);
  const respiration = range(
    summary.respirationAvg,
    summary.respirationMin,
    summary.respirationMax,
  );
  if (!rows.length && !spo2 && !respiration && summary.score === null)
    return null;

  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="text-sm font-medium">{m.sleep_night_summary_title()}</p>
      <dl className="mt-2 grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
        {rows.map((row) => (
          <div
            key={row.stage}
            className="flex items-baseline justify-between gap-3"
          >
            <dt className="text-muted-foreground">
              {stageStyle[row.stage].label()}
            </dt>
            <dd className="tabular-nums">
              {duration(row.seconds)}
              {row.percentage !== null && (
                <span className="text-muted-foreground">
                  {' · '}
                  {Math.round(row.percentage)}%
                </span>
              )}
            </dd>
          </div>
        ))}
        {spo2 !== null && (
          <div key="spo2" className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">
              {m.sleep_night_summary_spo2()}
            </dt>
            <dd className="tabular-nums">{spo2} %</dd>
          </div>
        )}
        {respiration !== null && (
          <div
            key="respiration"
            className="flex items-baseline justify-between gap-3"
          >
            <dt className="text-muted-foreground">
              {m.sleep_night_summary_respiration()}
            </dt>
            <dd className="tabular-nums">
              {respiration} {m.unit_breaths_per_minute()}
            </dd>
          </div>
        )}
        {summary.score !== null && (
          <div
            key="score"
            className="flex items-baseline justify-between gap-3"
          >
            <dt className="text-muted-foreground">
              {m.sleep_night_summary_score()}
            </dt>
            <dd className="tabular-nums">{summary.score}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

function NightChart({ night }: { night: SleepNightDto }) {
  const dateLabel = useMetricDateLabel();
  const length =
    (new Date(night.endAt).getTime() - new Date(night.startAt).getTime()) /
    1000;
  const rows = useMemo(
    () => (night.heartRate ?? []).map(([offset, bpm]) => ({ offset, bpm })),
    [night.heartRate],
  );
  const clock = (offset: number) =>
    nightClock(
      new Date(new Date(night.startAt).getTime() + offset * 1000).toISOString(),
      night.utcOffsetMinutes,
    );
  const values = rows.map((row) => row.bpm);
  const low = Math.floor((Math.min(...values) - 5) / 10) * 10;
  const high = Math.ceil((Math.max(...values) + 5) / 10) * 10;
  const minOffset = night.hrMinAt
    ? (new Date(night.hrMinAt).getTime() - new Date(night.startAt).getTime()) /
      1000
    : null;

  return (
    <ChartContainer
      config={{ bpm: { label: m.bpm() } }}
      className="h-[280px] w-full"
      role="img"
      aria-label={m.sleep_night_chart_label({ date: dateLabel(night.date) })}
    >
      <ComposedChart
        data={rows}
        margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
      >
        <CartesianGrid vertical={false} stroke="var(--border)" />
        {(night.stages ?? []).map(([from, to, stage]) => (
          <ReferenceArea
            key={`${from}-${stage}`}
            x1={from}
            x2={to}
            y1={low}
            y2={high}
            fill={stageStyle[stage].color}
            fillOpacity={stage === 'DEEP' ? 0.3 : 0.15}
            stroke="none"
            ifOverflow="hidden"
          />
        ))}
        <XAxis
          dataKey="offset"
          type="number"
          domain={[0, length]}
          ticks={hourTicks(night)}
          tickFormatter={clock}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
        />
        <YAxis
          type="number"
          domain={[low, high]}
          ticks={Array.from(
            { length: (high - low) / 10 + 1 },
            (_, index) => low + index * 10,
          )}
          tickLine={false}
          axisLine={false}
          width={36}
          tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
        />
        <ChartTooltip
          cursor={{ stroke: 'var(--border)' }}
          content={({ active, payload }) => {
            const row = payload?.[0]?.payload as
              { offset: number; bpm: number } | undefined;
            if (!active || !row) return null;
            return (
              <div className="rounded-lg border bg-background px-2.5 py-1.5 text-xs tabular-nums shadow-sm">
                <span className="font-semibold">
                  {Math.round(row.bpm)} {m.bpm()}
                </span>
                <span className="text-muted-foreground">
                  {' '}
                  · {clock(row.offset)}
                </span>
              </div>
            );
          }}
        />
        <Line
          dataKey="bpm"
          stroke="var(--chart-1)"
          strokeWidth={1.5}
          dot={false}
          activeDot={{ r: 4, fill: 'var(--chart-1)', stroke: 'none' }}
          connectNulls={false}
          isAnimationActive={false}
        />
        {minOffset !== null && night.hrMin !== null && (
          <ReferenceDot
            x={minOffset}
            y={night.hrMin}
            r={5}
            fill="var(--chart-1)"
            stroke="var(--background)"
            strokeWidth={2}
          />
        )}
      </ComposedChart>
    </ChartContainer>
  );
}

interface P {
  athleteId?: number;
}

/**
 * One night at a time: the heart rate from bedtime to waking up over the
 * sleep stages, with its lowest point and when it came.
 */
export function SleepNight({ athleteId }: P) {
  const [date, setDate] = useState<string>();
  const { data, isPending } = useSleepNightQuery(athleteId, date);
  const dateLabel = useMetricDateLabel();

  if (isPending) return <Skeleton className="h-[380px] rounded-lg" />;

  const night = data?.night;
  if (!night) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-12 text-center">
        <Moon className="size-6 text-muted-foreground" aria-hidden />
        <p className="font-medium">{m.sleep_night_empty_title()}</p>
        <p className="max-w-md text-sm text-muted-foreground">
          {m.sleep_night_sources()}
        </p>
      </div>
    );
  }

  const length =
    (new Date(night.endAt).getTime() - new Date(night.startAt).getTime()) /
    1000;
  const hrvValues = (night.hrv ?? []).map(([, value]) => value);
  const hrv = hrvValues.length
    ? hrvValues.reduce((sum, value) => sum + value, 0) / hrvValues.length
    : null;
  const shownStages = STAGES.filter(({ stage }) =>
    night.stages?.some(([, , s]) => s === stage),
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="icon"
          className="size-11"
          disabled={!data.previousDate}
          onClick={() => setDate(data.previousDate ?? undefined)}
          aria-label={m.sleep_night_previous()}
        >
          <ChevronLeft />
        </Button>
        <div className="text-center">
          <p className="font-semibold">
            {m.sleep_night_of({ date: dateLabel(night.date) })}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {m.sleep_night_window({
              bedtime: nightClock(night.startAt, night.utcOffsetMinutes),
              wake: nightClock(night.endAt, night.utcOffsetMinutes),
            })}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-11"
          disabled={!data.nextDate}
          onClick={() => setDate(data.nextDate ?? undefined)}
          aria-label={m.sleep_night_next()}
        >
          <ChevronRight />
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {night.heartRate && (
          <>
            <MetricTile
              label={m.sleep_night_hr_min()}
              value={round(night.hrMin)}
              unit={m.bpm()}
              caption={
                night.hrMinAt
                  ? m.sleep_night_at({
                      time: nightClock(night.hrMinAt, night.utcOffsetMinutes),
                    })
                  : undefined
              }
            />
            <MetricTile
              label={m.sleep_night_hr_avg()}
              value={round(night.hrAvg)}
              unit={m.bpm()}
            />
            <MetricTile
              label={m.sleep_night_hr_first_hour()}
              value={round(night.hrFirstHourAvg)}
              unit={m.bpm()}
            />
          </>
        )}
        <MetricTile label={m.sleep_night_duration()} value={duration(length)} />
        {hrv !== null && (
          <MetricTile
            label={m.sleep_night_hrv()}
            value={round(hrv)}
            unit="ms"
          />
        )}
      </div>

      {night.heartRate ? (
        <NightChart night={night} />
      ) : (
        <div className="rounded-lg border border-dashed px-6 py-10 text-center">
          <p className="font-medium">{m.sleep_night_summary_only()}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            {m.sleep_night_sources()}
          </p>
        </div>
      )}

      {shownStages.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {shownStages.map(({ stage, color, label }) => (
            <li key={stage} className="flex items-center gap-1.5">
              <span
                className="size-2.5 rounded-sm"
                style={{ background: color, opacity: 0.6 }}
                aria-hidden
              />
              {label()}
            </li>
          ))}
        </ul>
      )}
      {night.source === 'GARMIN' && <GarminAttributionText kind="data" />}

      <NightSummary night={night} />
    </div>
  );
}
