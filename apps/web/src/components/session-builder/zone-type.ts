import type {
  CreateWorkoutStepTarget,
  SPORT_TYPE,
  WorkoutTextZone,
} from '@openathlete/shared';
import {
  TRAINING_ZONE_TYPE,
  WORKOUT_TARGET_TYPE,
  defaultZoneType,
} from '@openathlete/shared';

import type { ZonesByType } from '../workout/workout-profile';

const ORDER = [
  TRAINING_ZONE_TYPE.HEARTRATE,
  TRAINING_ZONE_TYPE.PACE,
  TRAINING_ZONE_TYPE.POWER,
];

/**
 * The zone types the athlete has for the sport, the one a bare "Z3" means
 * first: the choices of the builder's zone row.
 */
export function zoneTypesFor(
  sport: SPORT_TYPE,
  zonesByType: ZonesByType,
  zones: WorkoutTextZone[],
): TRAINING_ZONE_TYPE[] {
  const owned = ORDER.filter((type) => zonesByType[type].length > 0);
  const first = defaultZoneType(sport, zones);
  return owned.includes(first)
    ? [first, ...owned.filter((type) => type !== first)]
    : owned;
}

/** The zone type the row shows: the one picked last, while the athlete has it */
export function pickZoneType(
  sport: SPORT_TYPE,
  zones: WorkoutTextZone[],
  available: TRAINING_ZONE_TYPE[],
  chosen: TRAINING_ZONE_TYPE | null,
): TRAINING_ZONE_TYPE {
  return chosen && available.includes(chosen)
    ? chosen
    : defaultZoneType(sport, zones);
}

const storageKey = (sport: SPORT_TYPE) =>
  `openathlete.builder.zoneType.${sport}`;

/** The zone type picked last for the sport on this device, if any */
export function readZoneType(sport: SPORT_TYPE): TRAINING_ZONE_TYPE | null {
  try {
    const stored = localStorage.getItem(storageKey(sport));
    return ORDER.find((type) => type === stored) ?? null;
  } catch {
    // Storage can be blocked (private window): the row falls back to the default
    return null;
  }
}

export function storeZoneType(sport: SPORT_TYPE, type: TRAINING_ZONE_TYPE) {
  try {
    localStorage.setItem(storageKey(sport), type);
  } catch {
    // Remembering the choice is a convenience; the switch still works
  }
}

/**
 * A step aims at one zone: picking one, of any type, replaces the zone it
 * had (and "open"), and keeps its other targets. Picking the zone it
 * already has clears it.
 */
export function toggleZoneTarget(
  targets: CreateWorkoutStepTarget[],
  zoneId: number,
): CreateWorkoutStepTarget[] {
  const had = targets.some(
    (target) =>
      target.targetType === WORKOUT_TARGET_TYPE.ZONE &&
      target.targetValue === zoneId,
  );
  const rest = targets.filter(
    (target) =>
      target.targetType !== WORKOUT_TARGET_TYPE.ZONE &&
      target.targetType !== WORKOUT_TARGET_TYPE.OPEN,
  );
  return had
    ? rest
    : [{ targetType: WORKOUT_TARGET_TYPE.ZONE, targetValue: zoneId }, ...rest];
}

/**
 * Targets typed for a step replace those of the same kind it had: a new
 * pace replaces the old pace, a zone the zone, and the rest stays.
 */
export function replaceTargets(
  targets: CreateWorkoutStepTarget[],
  added: CreateWorkoutStepTarget[],
): CreateWorkoutStepTarget[] {
  const kinds = new Set(added.map((target) => target.targetType));
  const kept = targets.filter(
    (target) =>
      !kinds.has(target.targetType) &&
      target.targetType !== WORKOUT_TARGET_TYPE.OPEN,
  );
  return [...kept, ...added];
}
