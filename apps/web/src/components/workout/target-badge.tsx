import { useGetMyAthleteQuery } from '@/api/athlete';
import { useGetLatestMetricsQuery } from '@/api/metric/metric.hooks';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useAthleteTrainingZones } from '@/hooks/use-training-zones';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { metricTypeLabelMap } from '@/utils/label-map/core/metric-type.label-map';
import { cn } from '@/utils/shadcn';
import { getTargetTypeLabel } from '@/utils/workout';
import { useMemo } from 'react';

import type { WorkoutStepTargetDto } from '@openathlete/shared';
import {
  SPORT_TYPE,
  TRAINING_ZONE_TYPE,
  formatTarget,
  lacksPercentageMetric,
  zoneForTarget,
} from '@openathlete/shared';

import { zoneBounds } from '../session-builder/step-format';
import { useWorkoutAthleteId } from './workout-athlete-context';
import { zoneValueFor } from './workout-profile';

interface TargetBadgeProps {
  target: WorkoutStepTargetDto;
  className?: string;
  showTooltip?: boolean;
  sport?: SPORT_TYPE;
  showAbsoluteValues?: boolean;
  /** The athlete the workout belongs to; default: the workout's athlete */
  athleteId?: number | null;
}

export function TargetBadge({
  target,
  className,
  showTooltip = true,
  showAbsoluteValues = false,
  sport,
  athleteId,
}: TargetBadgeProps) {
  const units = useUnits();
  const workoutAthleteId = useWorkoutAthleteId();
  const ownerId = athleteId === undefined ? workoutAthleteId : athleteId;
  const { data: me } = useGetMyAthleteQuery();
  // Zone ids and metrics are the session athlete's, not the viewer's
  const { zones: trainingZones } = useAthleteTrainingZones(ownerId);
  const { data: latestMetrics = {} } = useGetLatestMetricsQuery(
    showAbsoluteValues ? (ownerId ?? me?.athleteId) : undefined,
  );

  // Convert metrics format from Record<string, AthleteMetric> to Record<string, { value: number }>
  const metricsForFormat = useMemo(() => {
    const converted: Record<string, { value: number }> = {};
    Object.entries(latestMetrics).forEach(([key, metric]) => {
      if (metric && typeof metric === 'object' && 'value' in metric) {
        converted[key] = { value: metric.value };
      }
    });
    return converted;
  }, [latestMetrics]);

  const formatted = useMemo(
    () =>
      formatTarget(
        target,
        (metricType) => {
          return (
            metricTypeLabelMap[metricType as keyof typeof metricTypeLabelMap] ||
            metricType
          );
        },
        showAbsoluteValues ? metricsForFormat : undefined,
        trainingZones ?? [],
        // Until the zones load, no verdict on the zone
        trainingZones ? m.workout_target_unknown_zone() : '…',
        units.unitSystem,
        sport,
      ),
    [
      target,
      metricsForFormat,
      showAbsoluteValues,
      trainingZones,
      units.unitSystem,
      sport,
    ],
  );
  const zone = useMemo(() => {
    const found = zoneForTarget(target, trainingZones ?? [], sport);
    const values = found && zoneValueFor(found.values, sport);
    return values && { type: found.type as TRAINING_ZONE_TYPE, values };
  }, [target, trainingZones, sport]);
  const text = lacksPercentageMetric(target)
    ? m.workout_target_needs_metric()
    : showAbsoluteValues && zone
      ? `${formatted} · ${zoneBounds(zone.values, zone.type, units.unitSystem)}`
      : formatted;

  const label = getTargetTypeLabel(target.targetType);

  const badge = (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium',
        'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200',
        className,
      )}
      data-target-type={target.targetType}
      data-zone-min={zone?.values.min}
      data-zone-max={zone?.values.max}
    >
      {text}
    </span>
  );

  if (!showTooltip) {
    return badge;
  }

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>{badge}</TooltipTrigger>
        <TooltipContent>
          <p className="text-sm">
            <span className="font-medium">{label}:</span> {text}
          </p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
