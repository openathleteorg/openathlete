import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { useMemo } from 'react';

import { ActivityEvent, getSportConfig, isPaceUnit } from '@openathlete/shared';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table';
import {
  COMPARED_SIDES,
  ComparisonStatKey,
  comparisonRows,
} from './activity-comparison';

export function ComparedSideBadge({
  side,
  className,
}: {
  side: keyof typeof COMPARED_SIDES;
  className?: string;
}) {
  const { letter, color } = COMPARED_SIDES[side];
  return (
    <span
      className={cn(
        'inline-flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-background',
        className,
      )}
      style={{ backgroundColor: color }}
    >
      {letter}
    </span>
  );
}

const LABELS: Record<ComparisonStatKey, () => string> = {
  distance: m.distance,
  averageSpeed: m.average_speed,
  maxSpeed: m.max_speed,
  gap: m.gap,
  movingTime: m.moving_time,
  elapsedTime: m.elapsed_time,
  elevationGain: m.elevation_gain,
  averageHeartrate: m.average_heart_rate,
  maxHeartrate: m.max_heart_rate,
  averagePower: m.average_power,
  normalizedPower: m.normalized_power,
  maxPower: m.max_power,
  averageCadence: m.average_cadence,
  caloriesConsumed: m.calories_consumed,
  sweatLost: m.sweat_lost,
  fluidsIngested: m.fluids_ingested,
  trainingLoad: m.training_load,
};

const MISSING = '–';

/** The summaries of A and B side by side, with A minus B */
export function ActivityComparisonTable({
  a,
  b,
}: {
  a: ActivityEvent;
  b: ActivityEvent;
}) {
  const units = useUnits();
  const rows = useMemo(() => comparisonRows(a, b, units), [a, b, units]);
  const pace = isPaceUnit(units.speedUnit(getSportConfig(a.sport).speedUnit));

  return (
    <div className="space-y-3">
      <Table data-activity-compare-table>
        <TableHeader>
          <TableRow>
            <TableHead>
              <span className="sr-only">{m.activity_compare_stat()}</span>
            </TableHead>
            <TableHead className="text-right">
              <ComparedSideBadge side="a" />
            </TableHead>
            <TableHead className="text-right">
              <ComparedSideBadge side="b" />
            </TableHead>
            <TableHead className="text-right whitespace-normal">
              {m.activity_compare_difference()}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key} data-compare-stat={row.key}>
              <TableCell className="whitespace-normal">
                <div className="font-medium">{LABELS[row.key]()}</div>
                {row.unit && (
                  <div className="text-xs text-muted-foreground">
                    {row.unit}
                  </div>
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums" data-side="a">
                {row.a ?? MISSING}
              </TableCell>
              <TableCell className="text-right tabular-nums" data-side="b">
                {row.b ?? MISSING}
              </TableCell>
              <TableCell
                className="text-right font-medium tabular-nums"
                data-compare-difference
              >
                {row.difference ?? MISSING}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">
        {m.activity_compare_difference_hint()}
        {pace && ` ${m.activity_compare_pace_hint()}`}
      </p>
    </div>
  );
}
