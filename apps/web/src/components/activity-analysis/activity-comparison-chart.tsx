import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { KeyboardEvent, PointerEvent, useMemo, useRef, useState } from 'react';
import { Line, LineChart, ReferenceLine, XAxis, YAxis } from 'recharts';

import { ActivityStream, SPORT_TYPE } from '@openathlete/shared';

import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { ChartContainer } from '../ui/chart';
import { COMPARED_SIDES } from './activity-comparison';
import { AxisTicks } from './axis-ticks';
import { formatAxisValue } from './format';
import {
  ComparisonAxis,
  Reading,
  axisFormat,
  compareStreams,
  comparisonAxes,
  comparisonXSeries,
  readingAt,
  trackExtent,
} from './stream-alignment';
import { xAtClientX } from './stream-range';
import { useTrackFormat } from './track-format';
import { TrackKey } from './tracks';
import { useHiddenTracks } from './use-hidden-tracks';

type Side = keyof typeof COMPARED_SIDES;
const SIDES: Side[] = ['a', 'b'];
const MISSING = '–';
// Arrow keys move the cursor by this share of the axis
const KEY_STEP = 0.01;

interface P {
  a: ActivityStream | undefined;
  b: ActivityStream | undefined;
  sport: SPORT_TYPE;
}

/**
 * The streams of A and B overlaid, a chart per track, by distance or time.
 * One cursor reads both at the same point of the axis: with a mouse, a
 * finger sliding along the charts (it stays where the finger lifts), or the
 * arrow keys.
 */
export function ActivityComparisonChart({ a, b, sport }: P) {
  const units = useUnits();
  const { label, format } = useTrackFormat(sport);
  const { hidden, toggle } = useHiddenTracks(sport);
  const plotRef = useRef<HTMLDivElement>(null);
  const [axisChoice, setAxisChoice] = useState<ComparisonAxis>();
  const [cursor, setCursor] = useState<number>();

  const axes = useMemo(() => comparisonAxes(a, b), [a, b]);
  // Until the athlete picks one, distance when both have one, like the
  // activity page
  const axis = axisChoice && axes.includes(axisChoice) ? axisChoice : axes[0];
  const comparison = useMemo(
    () => compareStreams(a, b, sport, axis),
    [a, b, sport, axis],
  );
  const { domain, tracks } = comparison;
  const visible = tracks.filter((track) => !hidden.includes(track));

  const points = useMemo(() => {
    const result: Partial<
      Record<TrackKey, Record<Side, { x: number; v: number | null }[]>>
    > = {};
    for (const track of tracks) {
      const of = (side: Side) => {
        const series = comparison[side];
        const values = series?.values[track];
        return values
          ? series.x.map((x, i) => ({ x, v: values[i] ?? null }))
          : [];
      };
      result[track] = { a: of('a'), b: of('b') };
    }
    return result;
  }, [comparison, tracks]);

  if (!comparison.a && !comparison.b) return null;

  const formatX = (value: number) =>
    formatAxisValue(value, axisFormat(axis), units);
  const axisLabel = (kind: ComparisonAxis) =>
    kind === 'distance'
      ? m.distance()
      : kind === 'moving'
        ? m.moving_time()
        : axes.includes('moving')
          ? m.elapsed_time()
          : m.activity_chart_time();
  // Distance is offered only when both have one: say which one has none
  const distanceA = !!comparisonXSeries(a, 'distance');
  const distanceB = !!comparisonXSeries(b, 'distance');
  const withoutDistance: Side | undefined =
    distanceA === distanceB ? undefined : distanceA ? 'b' : 'a';
  const withoutData = SIDES.find((side) => !comparison[side]);

  const moveTo = (x: number | undefined) =>
    setCursor(
      x === undefined ? undefined : Math.min(domain[1], Math.max(domain[0], x)),
    );
  const xAtPointer = (event: PointerEvent<HTMLDivElement>) =>
    xAtClientX(event.clientX, plotRef.current?.getBoundingClientRect(), domain);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = (domain[1] - domain[0]) * KEY_STEP;
    const from = cursor ?? domain[0];
    const to =
      event.key === 'ArrowRight' || event.key === 'ArrowUp'
        ? from + step
        : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
          ? from - step
          : event.key === 'Home'
            ? domain[0]
            : event.key === 'End'
              ? domain[1]
              : undefined;
    if (to === undefined) return;
    event.preventDefault();
    moveTo(to);
  };

  const readingText = (track: TrackKey, reading: Reading) =>
    reading.state === 'value'
      ? format(track, reading.value)
      : reading.state === 'paused'
        ? m.activity_compare_paused()
        : MISSING;

  return (
    <Card data-activity-compare-chart data-axis={axis}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle>{m.activity_charts_title()}</CardTitle>
        {axes.length > 1 && (
          <div
            role="group"
            aria-label={m.activity_chart_axis()}
            className="flex rounded-md border p-0.5"
          >
            {axes.map((kind) => (
              <Button
                key={kind}
                size="sm"
                variant={axis === kind ? 'secondary' : 'ghost'}
                aria-pressed={axis === kind}
                className="h-11 px-3 text-xs sm:h-8"
                onClick={() => {
                  setAxisChoice(kind);
                  // A point on one axis is not the same point on another
                  setCursor(undefined);
                }}
                data-compare-axis={kind}
              >
                {axisLabel(kind)}
              </Button>
            ))}
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {(withoutDistance || withoutData) && (
          <div
            className="space-y-1 text-xs text-muted-foreground"
            data-compare-chart-note
          >
            {withoutData && (
              <p>
                {m.activity_compare_no_streams({
                  side: COMPARED_SIDES[withoutData].letter,
                })}
              </p>
            )}
            {withoutDistance && !withoutData && (
              <p>
                {m.activity_compare_no_distance({
                  side: COMPARED_SIDES[withoutDistance].letter,
                })}
              </p>
            )}
          </div>
        )}

        <div
          role="group"
          aria-label={m.activity_chart_tracks()}
          className="flex flex-wrap gap-1.5"
        >
          {tracks.map((track) => {
            const shown = !hidden.includes(track);
            return (
              <button
                key={track}
                type="button"
                aria-pressed={shown}
                data-track-toggle={track}
                onClick={() => toggle(track)}
                className={cn(
                  'flex min-h-11 items-center rounded-full border px-3 text-xs transition-colors sm:min-h-8',
                  shown
                    ? 'bg-secondary text-foreground'
                    : 'text-muted-foreground opacity-70',
                )}
              >
                {label(track)}
              </button>
            );
          })}
        </div>

        <div
          className="flex min-h-5 items-center text-xs"
          aria-live="off"
          data-compare-cursor
        >
          {cursor === undefined ? (
            <span className="text-muted-foreground">
              {m.activity_compare_charts_hint()}
            </span>
          ) : (
            <span className="font-medium tabular-nums">{formatX(cursor)}</span>
          )}
        </div>

        <div
          ref={plotRef}
          role="slider"
          tabIndex={0}
          aria-label={m.activity_compare_cursor()}
          aria-valuemin={domain[0]}
          aria-valuemax={domain[1]}
          aria-valuenow={cursor ?? domain[0]}
          aria-valuetext={formatX(cursor ?? domain[0])}
          className="relative select-none touch-pan-y rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onPointerDown={(event) => {
            const x = xAtPointer(event);
            if (x === undefined) return;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            moveTo(x);
          }}
          onPointerMove={(event) => {
            // A finger moves the cursor while it touches, a mouse always
            if (event.pointerType === 'touch' && !event.buttons) return;
            const x = xAtPointer(event);
            if (x !== undefined) moveTo(x);
          }}
          onPointerLeave={(event) => {
            // A finger lifts to read the values: the cursor stays
            if (event.pointerType !== 'touch') setCursor(undefined);
          }}
          onKeyDown={onKeyDown}
          data-chart-plot
        >
          {visible.map((track) => {
            const extent = trackExtent(comparison, track) ?? [0, 1];
            const missing = SIDES.find(
              (side) => comparison[side] && !comparison[side]?.values[track],
            );
            return (
              <div key={track} data-compare-track={track}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[11px]">
                  <span className="text-muted-foreground">{label(track)}</span>
                  <span className="flex flex-wrap items-baseline justify-end gap-x-3">
                    {missing && cursor === undefined && (
                      <span
                        className="text-muted-foreground"
                        data-track-missing={missing}
                      >
                        {m.activity_compare_track_missing({
                          side: COMPARED_SIDES[missing].letter,
                        })}
                      </span>
                    )}
                    {cursor !== undefined &&
                      SIDES.map((side) => (
                        <span
                          key={side}
                          className="flex items-center gap-1 tabular-nums"
                          data-cursor-value={side}
                        >
                          <span
                            aria-hidden
                            className="size-2 rounded-full"
                            style={{ background: COMPARED_SIDES[side].color }}
                          />
                          <span className="sr-only">
                            {COMPARED_SIDES[side].letter}
                          </span>
                          {readingText(
                            track,
                            readingAt(comparison[side], track, cursor),
                          )}
                        </span>
                      ))}
                  </span>
                </div>
                <ChartContainer
                  config={{
                    a: { label: COMPARED_SIDES.a.letter },
                    b: { label: COMPARED_SIDES.b.letter },
                  }}
                  className="aspect-auto h-16 w-full"
                >
                  <LineChart margin={{ top: 2, right: 0, bottom: 2, left: 0 }}>
                    <XAxis
                      type="number"
                      dataKey="x"
                      domain={domain}
                      allowDataOverflow
                      hide
                    />
                    <YAxis
                      type="number"
                      domain={extent}
                      allowDataOverflow
                      hide
                    />
                    {/* B first, so that A, read against it, draws on top */}
                    {(['b', 'a'] as const).map((side) => (
                      <Line
                        key={side}
                        data={points[track]?.[side]}
                        dataKey="v"
                        stroke={COMPARED_SIDES[side].color}
                        dot={false}
                        strokeWidth={1.25}
                        isAnimationActive={false}
                        connectNulls={false}
                      />
                    ))}
                    {cursor !== undefined && (
                      <ReferenceLine
                        x={cursor}
                        stroke="currentColor"
                        strokeOpacity={0.4}
                      />
                    )}
                  </LineChart>
                </ChartContainer>
              </div>
            );
          })}
          <AxisTicks view={domain} format={formatX} />
        </div>
      </CardContent>
    </Card>
  );
}
