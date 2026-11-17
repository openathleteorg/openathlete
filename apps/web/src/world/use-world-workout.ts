import { useGetMyAthleteQuery } from '@/api/athlete/athlete.hooks';
import { useGetEventQuery } from '@/api/event';
import { useGetLatestMetricsQuery } from '@/api/metric';
import { useGetTrainingZones } from '@/api/training-zone/training-zone.hooks';
import {
  buildZonesByType,
  metricValues,
} from '@/components/workout/workout-profile';
import { useMemo } from 'react';

import type { TrainingEvent, WorkoutStepDto } from '@openathlete/shared';
import {
  EVENT_TYPE,
  SPORT_TYPE,
  TRAINING_ZONE_TYPE,
  normalizeWorkoutForCreate,
} from '@openathlete/shared';

import { type ErgPlan, buildErgPlan } from './workout/erg-plan';

export interface WorldWorkout {
  eventId: number;
  name: string;
  plan: ErgPlan;
  /** The session already has an activity: a new ride is not linked to it */
  done: boolean;
}

/**
 * The planned session `eventId` as an ERG plan, against the rider's own FTP
 * and power zones: World rides with the legs of who is logged in.
 */
export function useWorldWorkout(eventId: number | null): {
  workout: WorldWorkout | null;
  isLoading: boolean;
} {
  const { data: event, isLoading } = useGetEventQuery(eventId ?? 0, {
    enabled: eventId !== null,
  } as Parameters<typeof useGetEventQuery>[1]);
  const { data: me } = useGetMyAthleteQuery();
  const { data: zones } = useGetTrainingZones(me?.athleteId ?? 0, {
    enabled: !!me?.athleteId,
  } as Parameters<typeof useGetTrainingZones>[1]);
  const { data: latest } = useGetLatestMetricsQuery();

  const workout = useMemo(() => {
    if (eventId === null || event?.type !== EVENT_TYPE.TRAINING) return null;
    const training = event as TrainingEvent;
    if (!training.workout) return null;
    const steps = normalizeWorkoutForCreate({
      steps: training.workout.steps as unknown as Partial<WorkoutStepDto>[],
    }).steps;
    const powerZones = buildZonesByType(zones ?? [], SPORT_TYPE.CYCLING)[
      TRAINING_ZONE_TYPE.POWER
    ].map((zone) => ({ id: zone.id, minW: zone.min, maxW: zone.max }));
    const plan = buildErgPlan(steps, {
      metrics: metricValues(latest),
      powerZones,
    });
    return plan.intervals.length
      ? { eventId, name: training.name, plan, done: !!training.relatedActivity }
      : null;
  }, [eventId, event, zones, latest]);

  return { workout, isLoading: eventId !== null && isLoading };
}
