import type {
  WorkoutStepTargetDto,
  ZoneReference,
} from '../types/dtos/core/workout.dto';
import { TRAINING_ZONE_TYPE, WORKOUT_TARGET_TYPE } from '../types/misc';
import { looksLikePercentage } from './target-intensity';

/** A training zone as far as matching a target needs */
export type ZoneCandidate = {
  trainingZoneId: number;
  type: string;
  index: number;
  name: string;
  /** Left out, the zone counts for every sport */
  values?: { sports?: string[] | null }[] | null;
};

type ZoneTarget = Pick<
  WorkoutStepTargetDto,
  'targetType' | 'targetValue' | 'zoneReference'
>;

/** The variable a target prescribes, including the known type of a zone. */
export function workoutTargetVariable(
  target: ZoneTarget,
  zones: readonly Pick<ZoneCandidate, 'trainingZoneId' | 'type'>[],
): string {
  if (target.targetType !== WORKOUT_TARGET_TYPE.ZONE) return target.targetType;
  return (
    zones.find((zone) => zone.trainingZoneId === target.targetValue)?.type ??
    target.zoneReference?.type ??
    target.targetType
  );
}

type PercentageTarget = Pick<
  WorkoutStepTargetDto,
  'targetType' | 'targetValue' | 'targetMin' | 'targetMax' | 'metricType'
>;

type StepWithTargets<T> = {
  targets?: T[] | null;
  repeatBlock?: { childSteps?: StepWithTargets<T>[] | null } | null;
};

/** Zone names match with case and whitespace ignored */
export const zoneNameKey = (name: string) =>
  name.replace(/\s+/g, '').toLowerCase();

/** Prefer bounds for this sport, then bounds explicitly applying to all sports. */
export function zoneValueForSport<
  T extends { sports?: readonly string[] | null },
>(values: readonly T[], sport: string): T | undefined {
  return (
    values.find((value) => value.sports?.includes(sport)) ??
    values.find((value) => !value.sports?.length)
  );
}

/** Whether a zone has bounds for the sport; no sports listed means every sport */
export function zoneAppliesTo(
  zone: Pick<ZoneCandidate, 'values'>,
  sport: string | null | undefined,
) {
  if (!sport || !zone.values) return true;
  return zone.values.some(
    // Rows written by hand or by old migrations may hold NULL
    ({ sports }) => !sports || sports.length === 0 || sports.includes(sport),
  );
}

/**
 * The athlete's zone a ZONE target means: the zone with its id if it is for
 * the sport, else the zone of the same type and name (case and spaces
 * ignored) for the sport, lowest first. A template keeps the zone ids of
 * the athlete it was made from, so the name finds another athlete's zone.
 */
export function zoneForTarget<Z extends ZoneCandidate>(
  target: ZoneTarget,
  zones: Z[],
  sport?: string | null,
): Z | undefined {
  if (target.targetType !== WORKOUT_TARGET_TYPE.ZONE) return undefined;
  const own = zones.find((zone) => zone.trainingZoneId === target.targetValue);
  if (own && zoneAppliesTo(own, sport)) return own;
  const reference = target.zoneReference;
  if (!reference) return undefined;
  return zones
    .filter(
      (zone) =>
        zone.type === reference.type &&
        zoneAppliesTo(zone, sport) &&
        zoneNameKey(zone.name) === zoneNameKey(reference.name),
    )
    .sort(
      (a, b) => a.index - b.index || a.trainingZoneId - b.trainingZoneId,
    )[0];
}

/** The reference that finds this zone again by name; none without a name */
export function zoneReferenceOf(zone: ZoneCandidate): ZoneReference | null {
  const name = zone.name.trim();
  return name ? { type: zone.type as TRAINING_ZONE_TYPE, name } : null;
}

function withZoneReference<T extends ZoneTarget>(
  target: T,
  zones: ZoneCandidate[],
): T {
  if (target.targetType !== WORKOUT_TARGET_TYPE.ZONE) return target;
  const zone = zones.find((z) => z.trainingZoneId === target.targetValue);
  const reference = zone && zoneReferenceOf(zone);
  if (
    !reference ||
    (target.zoneReference?.type === reference.type &&
      target.zoneReference.name === reference.name)
  )
    return target;
  return { ...target, zoneReference: reference };
}

/**
 * The steps with each ZONE target naming the zone its id points to, when that
 * zone is one of `zones`. Other targets keep their reference: an id from
 * another athlete still finds its zone by that name. Unchanged steps are
 * returned as they were.
 */
export function withZoneReferences<
  T extends ZoneTarget,
  S extends StepWithTargets<T>,
>(steps: S[], zones: ZoneCandidate[]): S[] {
  return steps.map((step) => {
    const targets = step.targets?.map((t) => withZoneReference(t, zones));
    const children = step.repeatBlock?.childSteps;
    const childSteps = children && withZoneReferences(children, zones);
    const targetsChanged = targets?.some((t, i) => t !== step.targets?.[i]);
    const childrenChanged = childSteps?.some((c, i) => c !== children?.[i]);
    if (!targetsChanged && !childrenChanged) return step;
    return {
      ...step,
      ...(targetsChanged && { targets }),
      ...(childrenChanged && {
        repeatBlock: { ...step.repeatBlock, childSteps },
      }),
    };
  });
}

// Not PACE: an absolute pace is stored in m/s, and slow paces (2 m/s and less)
// read like a fraction
const PERCENTAGE_TARGET_TYPES: string[] = [
  WORKOUT_TARGET_TYPE.HEARTRATE,
  WORKOUT_TARGET_TYPE.POWER,
];

/**
 * A heart rate or power target written as a share (0.8 for 80%) without the
 * metric it is a share of. Displays fall back to population defaults, and the
 * API cannot tell which of the athlete's metrics it needs.
 */
export function lacksPercentageMetric(target: PercentageTarget): boolean {
  return (
    !target.metricType &&
    PERCENTAGE_TARGET_TYPES.includes(target.targetType) &&
    [target.targetValue, target.targetMin, target.targetMax].some(
      looksLikePercentage,
    )
  );
}

/** Whether any target of the steps, repeats included, lacks its metric */
export function stepsLackPercentageMetric(
  steps: StepWithTargets<PercentageTarget>[],
): boolean {
  return steps.some(
    (step) =>
      (step.targets ?? []).some(lacksPercentageMetric) ||
      stepsLackPercentageMetric(step.repeatBlock?.childSteps ?? []),
  );
}
