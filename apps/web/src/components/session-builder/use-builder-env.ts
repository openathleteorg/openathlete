import { useGetMyAthleteQuery } from '@/api/athlete';
import { useGetLatestMetricsQuery } from '@/api/metric/metric.hooks';
import { useAthleteTrainingZones } from '@/hooks/use-training-zones';
import { useUnits } from '@/hooks/use-units';
import { getLocale } from '@/paraglide/runtime';
import { useCallback, useMemo, useState } from 'react';

import type {
  SPORT_TYPE,
  UnitSystem,
  WorkoutTextLocale,
  WorkoutTextZone,
} from '@openathlete/shared';
import { TRAINING_ZONE_TYPE } from '@openathlete/shared';

import {
  type ZonesByType,
  buildZonesByType,
  metricValues,
} from '../workout/workout-profile';
import {
  pickZoneType,
  readZoneType,
  storeZoneType,
  zoneTypesFor,
} from './zone-type';

/**
 * What the builder reads targets against: the session athlete's zones for
 * the sport, their metrics, and the language step words are written in.
 */
export interface BuilderEnv {
  sport: SPORT_TYPE;
  athleteId: number | null;
  /** Zones as the workout text names them: "Z3" is index 2 of its type */
  zones: WorkoutTextZone[];
  zonesByType: ZonesByType;
  /**
   * The zone type the zone rows show: the one picked last for the sport,
   * else the one a bare "Z3" means. The text keeps its own meaning.
   */
  zoneType: TRAINING_ZONE_TYPE;
  /** The types the athlete has zones of for the sport, to switch between */
  zoneTypes: TRAINING_ZONE_TYPE[];
  /** Shows another zone type, remembered for the sport on this device */
  setZoneType: (type: TRAINING_ZONE_TYPE) => void;
  metrics: Record<string, { value: number }> | undefined;
  locale: WorkoutTextLocale;
  unitSystem: UnitSystem;
}

export function useBuilderEnv(
  sport: SPORT_TYPE,
  athleteId: number | null,
): BuilderEnv {
  const units = useUnits();
  const { data: me } = useGetMyAthleteQuery();
  const { zones: athleteZones } = useAthleteTrainingZones(athleteId);
  const { data: latestMetrics } = useGetLatestMetricsQuery(
    athleteId ?? me?.athleteId,
  );
  // Picked in this builder, by sport; the device remembers it for the next
  const [picked, setPicked] = useState<
    Partial<Record<SPORT_TYPE, TRAINING_ZONE_TYPE>>
  >({});
  const chosen = picked[sport] ?? readZoneType(sport);
  const setZoneType = useCallback(
    (type: TRAINING_ZONE_TYPE) => {
      storeZoneType(sport, type);
      setPicked((current) => ({ ...current, [sport]: type }));
    },
    [sport],
  );

  return useMemo(() => {
    const zonesByType = buildZonesByType(athleteZones ?? [], sport);
    const zones: WorkoutTextZone[] = (
      Object.values(TRAINING_ZONE_TYPE) as TRAINING_ZONE_TYPE[]
    ).flatMap((type) =>
      zonesByType[type].map((zone) => ({
        trainingZoneId: zone.id,
        type,
        index: zone.index,
        name: zone.name,
      })),
    );
    const zoneTypes = zoneTypesFor(sport, zonesByType, zones);
    return {
      sport,
      athleteId,
      zones,
      zonesByType,
      zoneType: pickZoneType(sport, zones, zoneTypes, chosen),
      zoneTypes,
      setZoneType,
      metrics: metricValues(latestMetrics),
      locale: getLocale() as WorkoutTextLocale,
      unitSystem: units.unitSystem,
    };
  }, [
    athleteZones,
    sport,
    athleteId,
    latestMetrics,
    units.unitSystem,
    chosen,
    setZoneType,
  ]);
}
