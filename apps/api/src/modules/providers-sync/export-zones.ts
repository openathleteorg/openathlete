import {
  type NormalizedWorkout,
  WORKOUT_TARGET_TYPE,
  type WorkoutDto,
  type ZoneCandidate,
  type ZoneReference,
  zoneForTarget,
} from '@openathlete/shared';

/** What the adapters read of the athlete's zones: values for the bounds, type and name to match */
export const EXPORT_ZONE_SELECT = {
  trainingZoneId: true,
  type: true,
  name: true,
  index: true,
  values: { select: { min: true, max: true, sports: true } },
} as const;

type ZoneTarget = {
  targetType: string;
  targetValue?: number | null;
  zoneReference?: ZoneReference | null;
};

type StepWithTargets = {
  targets?: ZoneTarget[] | null;
  repeatBlock?: { childSteps?: StepWithTargets[] | null } | null;
};

/**
 * The athlete's zone a ZONE target is exported with: the zone of its id,
 * else, when that zone was deleted, the zone of the same type and name.
 * Undefined when there is none: the step reaches the watch with no target.
 */
function exportZoneId(
  target: ZoneTarget,
  zones: ZoneCandidate[],
  sport: string,
): number | undefined {
  if (zones.some((zone) => zone.trainingZoneId === target.targetValue))
    return target.targetValue!;
  return zoneForTarget(
    {
      targetType: WORKOUT_TARGET_TYPE.ZONE,
      targetValue: target.targetValue,
      zoneReference: target.zoneReference,
    },
    zones,
    sport,
  )?.trainingZoneId;
}

function withExportZone<T extends ZoneTarget>(
  target: T,
  zones: ZoneCandidate[],
  sport: string,
): T {
  if (target.targetType !== WORKOUT_TARGET_TYPE.ZONE) return target;
  const zoneId = exportZoneId(target, zones, sport);
  return zoneId === undefined ? target : { ...target, targetValue: zoneId };
}

/**
 * The workout an adapter maps, with each ZONE target on one of the athlete's
 * current zones. The adapters look zones up by id alone.
 */
export function withExportZones(
  workout: WorkoutDto,
  zones: ZoneCandidate[],
  sport: string,
): WorkoutDto {
  const mapStep = <S extends StepWithTargets>(step: S): S => ({
    ...step,
    ...(step.targets && {
      targets: step.targets.map((t) => withExportZone(t, zones, sport)),
    }),
    ...(step.repeatBlock?.childSteps && {
      repeatBlock: {
        ...step.repeatBlock,
        childSteps: step.repeatBlock.childSteps.map(mapStep),
      },
    }),
  });
  return { ...workout, steps: (workout.steps ?? []).map(mapStep) };
}

export type ResolvedExportZones = {
  workout: NormalizedWorkout;
  /** Steps whose zone target points to no zone: the watch gets them open */
  lostSteps: number;
};

/**
 * The exported workout as `withExportZones` resolves it, for the content
 * hash and to count the steps left without a target. `zoneReference` is
 * dropped: it is in no provider format, and keeping it would change the
 * hash of every past export and resend them.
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
      const zoneId = exportZoneId(
        { ...target, zoneReference },
        zones,
        workout.sport,
      );
      if (zoneId === undefined) lost = true;
      return { ...target, targetValue: zoneId ?? target.targetValue };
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
