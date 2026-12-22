import type {
  CreateWorkoutStepTarget,
  SPORT_TYPE,
  WorkoutTextZone,
} from '@openathlete/shared';
import {
  TRAINING_ZONE_TYPE,
  WORKOUT_TARGET_TYPE,
  defaultZoneType,
  workoutTargetVariable,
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
  zones: WorkoutTextZone[],
): CreateWorkoutStepTarget[] {
  const had = targets.some(
    (target) =>
      target.targetType === WORKOUT_TARGET_TYPE.ZONE &&
      target.targetValue === zoneId,
  );
  return had
    ? targets.filter(
        (target) =>
          target.targetType !== WORKOUT_TARGET_TYPE.ZONE &&
          target.targetType !== WORKOUT_TARGET_TYPE.OPEN,
      )
    : replaceTargets(
        targets,
        [{ targetType: WORKOUT_TARGET_TYPE.ZONE, targetValue: zoneId }],
        zones,
      );
}

/** Keep complementary variables, replacing the same variable even if it was
 * entered as a zone. The existing single-zone selector still replaces a zone
 * with the newly selected zone.
 */
export function replaceTargets(
  targets: CreateWorkoutStepTarget[],
  added: CreateWorkoutStepTarget[],
  zones: WorkoutTextZone[],
): CreateWorkoutStepTarget[] {
  const kinds = new Set(
    added.map((target) => workoutTargetVariable(target, zones)),
  );
  const hasZone = added.some(
    (target) => target.targetType === WORKOUT_TARGET_TYPE.ZONE,
  );
  const isKept = (target: CreateWorkoutStepTarget) =>
    !kinds.has(workoutTargetVariable(target, zones)) &&
    target.targetType !== WORKOUT_TARGET_TYPE.OPEN &&
    !(hasZone && target.targetType === WORKOUT_TARGET_TYPE.ZONE);
  const kept = targets.filter(isKept);
  if (hasZone) return [...added, ...kept];
  // In the place of the first one replaced: watches follow the first target
  const replaced = targets.findIndex((target) => !isKept(target));
  const at =
    replaced === -1
      ? kept.length
      : targets.slice(0, replaced).filter(isKept).length;
  return [...kept.slice(0, at), ...added, ...kept.slice(at)];
}
