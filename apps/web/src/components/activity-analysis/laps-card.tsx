import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { formatPercent, formatTick } from '@/utils/number-format';
import { cn } from '@/utils/shadcn';
import { getStepTypeLabel } from '@/utils/workout/formatters';
import { Square, SquareCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import {
  ActivityEvent,
  WORKOUT_STEP_TYPE,
  formatDuration,
  formatSpeed,
  formatSpeedUnit,
  getSportConfig,
} from '@openathlete/shared';

import { useActivityDetailsSelection } from '../event-details/activity-details-selection-context';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table';
import {
  LapOptions,
  LapRow,
  LapSource,
  ResolvedTarget,
  availableLapSources,
  lapAverages,
  lapRows,
} from './laps';
import { stepComplianceDot, stepComplianceLabel } from './laps-options';
import { RangeStats, indexRange, xSeries } from './stream-range';
import { useHiddenTracks } from './use-hidden-tracks';

interface P {
  event: ActivityEvent;
  options: LapOptions;
}

/**
 * The laps at a glance, on a phone: as wide as they lasted, as tall as they
 * were fast. The table under it says the same in figures.
 */
function LapBars({
  rows,
  selected,
  onToggle,
  label,
}: {
  rows: LapRow[];
  selected: Set<string>;
  onToggle: (row: LapRow) => void;
  label: (row: LapRow, index: number) => string;
}) {
  const speeds = rows.map((row) => row.stats.averageSpeed ?? 0);
  const fastest = Math.max(...speeds);
  const slowest = Math.min(...speeds.filter((speed) => speed > 0));
  if (!Number.isFinite(slowest)) return null;
  return (
    <div className="flex h-28 items-end gap-0.5 px-4 pb-3 md:hidden">
      {rows.map((row, index) => {
        const share =
          fastest > slowest
            ? Math.max(0, (speeds[index] - slowest) / (fastest - slowest))
            : 1;
        return (
          <button
            key={row.key}
            type="button"
            tabIndex={-1}
            aria-hidden
            title={label(row, index)}
            onClick={() => onToggle(row)}
            className="flex h-full min-w-0 items-end"
            style={{ flexGrow: Math.max(1, row.endTime - row.startTime) }}
          >
            <span
              className={cn(
                'w-full rounded-t-md transition-colors',
                selected.has(row.key)
                  ? 'bg-primary'
                  : row.active
                    ? 'bg-chart-1'
                    : 'bg-muted-foreground/25',
              )}
              style={{ height: `${30 + share * 70}%` }}
            />
          </button>
        );
      })}
    </div>
  );
}

/**
 * The activity cut into parts: the planned steps against their targets, the
 * watch's laps, or even splits. A row selects its part on the charts.
 */
export function LapsCard({ event, options }: P) {
  const units = useUnits();
  const { hidden } = useHiddenTracks(event.sport);
  const config = getSportConfig(event.sport);
  const speedUnit = units.speedUnit(config.speedUnit);
  const { domain, setDomain, fullDomain, xAxis } =
    useActivityDetailsSelection();
  const sources = useMemo(() => availableLapSources(options), [options]);
  const [chosen, setChosen] = useState<LapSource>();
  const source = chosen && sources.includes(chosen) ? chosen : sources[0];
  const [workOnly, setWorkOnly] = useState(false);
  // A single lap follows the shared chart selection. Keep disjoint laps
  // (and device laps with no chart) here instead of spanning the recoveries.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (domain) setPicked(new Set());
  }, [domain]);
  useEffect(() => {
    setPicked(new Set());
  }, [event.eventId, source, workOnly]);

  const allRows = useMemo(
    () => (source ? lapRows(source, options) : []),
    [source, options],
  );
  if (!source || !allRows.length) return null;
  const rows =
    source === 'plan' && workOnly
      ? allRows.filter((row) => row.active)
      : allRows;

  const has = (pick: (row: LapRow) => number | undefined) =>
    rows.some((row) => pick(row) !== undefined);
  const columns = {
    distance: has((row) => row.stats.distanceM),
    speed: config.showSpeed && has((row) => row.stats.averageSpeed),
    heartrate: has((row) => row.stats.averageHeartrate),
    power: has((row) => row.stats.averagePower),
    cadence: config.showCadence && has((row) => row.stats.averageCadence),
    // Off until asked for, like its chart
    torque: !hidden.includes('torque') && has((row) => row.stats.averageTorque),
    elevation: config.showElevation && has((row) => row.stats.elevationGainM),
    target: source === 'plan' && rows.some((row) => row.target),
    climb: source === 'climbs',
  };

  const speed = (value: number) =>
    `${formatSpeed(value, speedUnit, getLocale())} ${formatSpeedUnit(speedUnit)}`;
  const formatTarget = ({ metric, min, max }: ResolvedTarget) => {
    const one = (value: number) => {
      if (metric === 'speed') return formatSpeed(value, speedUnit, getLocale());
      return `${Math.round(value)}`;
    };
    const unit =
      metric === 'speed'
        ? formatSpeedUnit(speedUnit)
        : metric === 'heartrate'
          ? m.bpm()
          : metric === 'power'
            ? m.watts()
            : options.cadenceFactor === 2
              ? m.ppm()
              : m.rpm();
    // Slower paces are lower speeds: list them first as a pace range reads
    const [low, high] =
      metric === 'speed' && config.speedLabel === 'pace'
        ? [max, min]
        : [min, max];
    return low === high
      ? `${one(low)} ${unit}`
      : `${one(low)}–${one(high)} ${unit}`;
  };
  const formatActual = (row: LapRow) => {
    if (!row.target || row.actual === undefined) return null;
    if (row.target.metric === 'speed')
      return formatSpeed(row.actual, speedUnit, getLocale());
    return `${Math.round(row.actual)}`;
  };

  const sourceLabel = (value: LapSource) => {
    if (value === 'plan') return m.activity_laps_source_plan();
    if (value === 'device') return m.activity_laps_source_device();
    if (value === 'intervals') return m.activity_laps_source_intervals();
    if (value === 'climbs') return m.activity_laps_source_climbs();
    const meters = options.splitMeters ?? 1000;
    return m.activity_laps_source_splits({
      distance:
        meters >= 1000
          ? `${formatTick(units.distanceValue(meters), 2)} ${units.distanceLabel}`
          : `${meters} ${m.meters()}`,
    });
  };

  const series = xSeries(options.stream, xAxis);
  const rowDomain = (row: LapRow): [number, number] | undefined => {
    const time = options.stream?.time;
    const range = time && indexRange(time, [row.startTime, row.endTime]);
    if (!fullDomain || !range || !series) return;
    const from = series[range[0]];
    const to = series[range[1]];
    if (to > from) return [from, to];
  };
  const selected = rows.filter((row) => {
    if (!domain) return picked.has(row.key);
    const range = rowDomain(row);
    return range && range[0] === domain[0] && range[1] === domain[1];
  });
  const selectedKeys = new Set(selected.map((row) => row.key));
  const averages = lapAverages(selected, speedUnit);
  const select = (next: LapRow[]) => {
    const range = next.length === 1 ? rowDomain(next[0]) : undefined;
    setDomain(range);
    setPicked(new Set(range ? [] : next.map((row) => row.key)));
  };
  const toggle = (row: LapRow) =>
    select(
      selectedKeys.has(row.key)
        ? selected.filter((item) => item.key !== row.key)
        : [...selected, row],
    );

  const rowLabel = (row: LapRow, position: number) => {
    if (!row.planned) return `${position}`;
    const { step, repetition } = row.planned;
    const name =
      step.name || getStepTypeLabel(step.stepType as WORKOUT_STEP_TYPE);
    return repetition
      ? `${name} ${repetition.index}/${repetition.count}`
      : name;
  };

  const statsCells = (stats: Partial<RangeStats>, grade?: number) => (
    <>
      <TableCell className="text-right">
        {stats.durationSec === undefined
          ? '–'
          : formatDuration(Math.round(stats.durationSec))}
      </TableCell>
      {columns.distance && (
        <TableCell className="text-right">
          {stats.distanceM !== undefined
            ? `${units.formatDist(stats.distanceM)} ${units.distanceLabel}`
            : '–'}
        </TableCell>
      )}
      {columns.speed && (
        <TableCell className="text-right">
          {stats.averageSpeed !== undefined ? speed(stats.averageSpeed) : '–'}
        </TableCell>
      )}
      {columns.heartrate && (
        <TableCell className="text-right">
          {stats.averageHeartrate !== undefined
            ? Math.round(stats.averageHeartrate)
            : '–'}
        </TableCell>
      )}
      {columns.power && (
        <TableCell className="text-right">
          {stats.averagePower !== undefined
            ? Math.round(stats.averagePower)
            : '–'}
        </TableCell>
      )}
      {columns.cadence && (
        <TableCell className="text-right">
          {stats.averageCadence !== undefined
            ? Math.round(stats.averageCadence * options.cadenceFactor)
            : '–'}
        </TableCell>
      )}
      {columns.torque && (
        <TableCell className="text-right">
          {stats.averageTorque !== undefined
            ? Math.round(stats.averageTorque)
            : '–'}
        </TableCell>
      )}
      {columns.elevation && (
        <TableCell className="text-right">
          {stats.elevationGainM !== undefined
            ? `${units.elevation(stats.elevationGainM)} ${units.elevationLabel}`
            : '–'}
        </TableCell>
      )}
      {columns.climb && (
        <TableCell className="text-right">
          {grade === undefined ? '–' : formatPercent(grade, { decimals: 1 })}
        </TableCell>
      )}
    </>
  );

  return (
    <Card className="col-span-2" data-laps-card={source}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle>{m.activity_laps_title()}</CardTitle>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3">
          {source === 'plan' && (
            <div className="flex items-center gap-2">
              <Switch
                id={`work-only-${event.eventId}`}
                checked={workOnly}
                onCheckedChange={setWorkOnly}
              />
              <Label htmlFor={`work-only-${event.eventId}`} className="text-xs">
                {m.activity_laps_work_only()}
              </Label>
            </div>
          )}
          {sources.length > 1 && (
            // Five ways to cut an activity are wider than a phone: they
            // scroll among themselves rather than widen the page
            <div
              role="group"
              aria-label={m.activity_laps_source()}
              className="scrollbar-hide flex max-w-full overflow-x-auto rounded-md border p-0.5"
            >
              {sources.map((value) => (
                <Button
                  key={value}
                  size="sm"
                  variant={value === source ? 'secondary' : 'ghost'}
                  aria-pressed={value === source}
                  className="h-8 px-3 text-xs"
                  onClick={() => setChosen(value)}
                >
                  {sourceLabel(value)}
                </Button>
              ))}
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <div className="flex min-h-11 items-center justify-between gap-2 px-4 text-xs md:px-6">
          <span role="status" className="text-muted-foreground">
            {selected.length
              ? m.activity_laps_selected({ count: selected.length })
              : m.activity_laps_hint()}
          </span>
          {selected.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-11 text-xs md:h-8"
              onClick={() => select([])}
            >
              {m.activity_laps_clear()}
            </Button>
          )}
        </div>
        {columns.speed && rows.length > 1 && (
          <LapBars
            rows={rows}
            selected={selectedKeys}
            onToggle={toggle}
            label={(row, index) => rowLabel(row, index + 1)}
          />
        )}
        <div className="overflow-x-auto md:[&_:is(td,th):first-child]:pl-6 md:[&_:is(td,th):last-child]:pr-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  {source === 'plan' ? m.activity_laps_step() : '#'}
                </TableHead>
                <TableHead className="text-right">{m.duration()}</TableHead>
                {columns.distance && (
                  <TableHead className="text-right">{m.distance()}</TableHead>
                )}
                {columns.speed && (
                  <TableHead className="text-right">
                    {config.speedLabel === 'pace' ? m.pace() : m.speed()}
                  </TableHead>
                )}
                {columns.heartrate && (
                  <TableHead className="text-right">{m.heart_rate()}</TableHead>
                )}
                {columns.power && (
                  <TableHead className="text-right">{m.power()}</TableHead>
                )}
                {columns.cadence && (
                  <TableHead className="text-right">{m.cadence()}</TableHead>
                )}
                {columns.torque && (
                  <TableHead className="text-right">
                    {m.torque()} (Nm)
                  </TableHead>
                )}
                {columns.elevation && (
                  <TableHead className="text-right">
                    {m.elevation_gain()}
                  </TableHead>
                )}
                {columns.climb && (
                  <>
                    <TableHead className="text-right">
                      {m.activity_climb_grade()}
                    </TableHead>
                    <TableHead className="text-right">
                      {m.activity_climb_category()}
                    </TableHead>
                  </>
                )}
                {columns.target && (
                  <TableHead>{m.activity_laps_target()}</TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, i) => (
                <TableRow
                  key={row.key}
                  data-lap-row={row.key}
                  data-state={
                    selectedKeys.has(row.key) ? 'selected' : undefined
                  }
                  className={cn(
                    'cursor-pointer tabular-nums data-[state=selected]:bg-primary/10',
                    !row.active && 'text-muted-foreground',
                  )}
                  onClick={() => toggle(row)}
                >
                  <TableCell className="whitespace-nowrap py-0">
                    <button
                      type="button"
                      className="flex min-h-11 min-w-11 items-center gap-2 text-left font-medium hover:underline md:min-h-9"
                      aria-pressed={selectedKeys.has(row.key)}
                      aria-label={`${rowLabel(row, i + 1)} · ${m.activity_laps_select()}`}
                    >
                      {selectedKeys.has(row.key) ? (
                        <SquareCheck
                          className="size-4 text-primary"
                          aria-hidden
                        />
                      ) : (
                        <Square
                          className="size-4 text-muted-foreground"
                          aria-hidden
                        />
                      )}
                      {rowLabel(row, i + 1)}
                    </button>
                  </TableCell>
                  {statsCells(row.stats, row.climb?.grade)}
                  {columns.climb && row.climb && (
                    <TableCell className="text-right" data-climb-category>
                      {row.climb.category === 'HC'
                        ? m.activity_climb_hc()
                        : (row.climb.category ?? '–')}
                    </TableCell>
                  )}
                  {columns.target && (
                    <TableCell className="whitespace-nowrap">
                      {row.target ? (
                        <span
                          className="flex items-center gap-2"
                          data-step-compliance={row.compliance}
                        >
                          {row.compliance && (
                            <span
                              aria-hidden
                              className={cn(
                                'size-2 shrink-0 rounded-full',
                                stepComplianceDot[row.compliance],
                              )}
                            />
                          )}
                          <span>{formatTarget(row.target)}</span>
                          {formatActual(row) && (
                            <span className="text-muted-foreground">
                              → {formatActual(row)}
                            </span>
                          )}
                          {row.compliance && (
                            <span className="sr-only">
                              {stepComplianceLabel[row.compliance]()}
                            </span>
                          )}
                        </span>
                      ) : (
                        '–'
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
            {averages && (
              <TableFooter>
                <TableRow className="tabular-nums" data-lap-average>
                  <TableHead scope="row">{m.activity_laps_average()}</TableHead>
                  {statsCells(averages, averages.grade)}
                  {columns.climb && (
                    <TableCell className="text-right">–</TableCell>
                  )}
                  {columns.target && <TableCell>–</TableCell>}
                </TableRow>
              </TableFooter>
            )}
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
