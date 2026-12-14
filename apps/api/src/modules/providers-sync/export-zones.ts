import {
  type NormalizedWorkout,
  WORKOUT_TARGET_TYPE,
  type ZoneCandidate,
  zoneForTarget,
} from '@openathlete/shared';

export type ResolvedExportZones = {
  workout: NormalizedWorkout;
  /** Steps whose zone target points to no zone: the watch gets them open */
  lostSteps: number;
};

/**
 * The workout with each ZONE target pointing to one of the athlete's current
 * zones. A deleted zone is replaced by the athlete's zone of the same type
 * and name; without one, the target stays and is counted in `lostSteps`.
 * `zoneReference` is dropped: it is in no provider format, and keeping it
 * would change the content hash of every past export and resend them.
 */
export function resolveExportZones(
  workout: NormalizedWorkout,
  zones: ZoneCandidate[],
): ResolvedExportZones {
  let lostSteps = 0;
  const steps = workout.steps.map((step) => {
    if (!step.targets) return step;
    let lost = false;
    const targets = step.targets.map(({ zoneReference, ...target }) => {
      if (target.targetType !== WORKOUT_TARGET_TYPE.ZONE) return target;
      if (zones.some((zone) => zone.trainingZoneId === target.targetValue))
        return target;
      const named = zoneForTarget(
        { ...target, zoneReference },
        zones,
        workout.sport,
      );
      if (named) return { ...target, targetValue: named.trainingZoneId };
      lost = true;
      return target;
    });
    if (lost) lostSteps += 1;
    return { ...step, targets };
  });
  return { workout: { ...workout, steps }, lostSteps };
}

/** Whether the workout has a ZONE target, so the athlete's zones are needed */
export const hasZoneTargets = (workout: NormalizedWorkout) =>
  workout.steps.some((step) =>
    (step.targets ?? []).some(
      (target) => target.targetType === WORKOUT_TARGET_TYPE.ZONE,
    ),
  );
