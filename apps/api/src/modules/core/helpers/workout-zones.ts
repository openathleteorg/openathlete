import { MetricType, SportType, TrainingZoneType } from '@openathlete/database';
import {
  METRIC_TYPE,
  MissingTarget,
  TRAINING_ZONE_TYPE,
  WORKOUT_TARGET_TYPE,
  zoneAppliesTo,
  zoneForTarget,
  zoneNameKey,
  zoneReferenceOf,
  zoneReferenceSchema,
} from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/**
 * A ZONE target stores the id of one of the session athlete's training zones
 * and a reference to it by type and name. Ids are per athlete, so placing a
 * workout on an athlete resolves each target to that athlete's zone of the
 * same name (or, without a reference, the same rank), and a percentage to a
 * metric the athlete has. Whatever cannot be resolved is reported, never
 * dropped: callers refuse the write (`athlete-targets.ts`).
 */

type ZoneTargetLike = {
  targetType: string;
  targetValue?: number | null;
  targetMin?: number | null;
  targetMax?: number | null;
  metricType?: string | null;
  zoneReference?: unknown;
};

/** The step shapes in use: DTOs, Prisma rows, with or without repeats */
export type StepWithZoneTargets = {
  targets?: ZoneTargetLike[] | null;
  childSteps?: StepWithZoneTargets[] | null;
  repeatBlock?: { childSteps?: StepWithZoneTargets[] | null } | null;
};

export type ZoneForMatching = {
  trainingZoneId: number;
  athleteId: number;
  type: TrainingZoneType | `${TrainingZoneType}`;
  index: number;
  values: { sports: (SportType | `${SportType}`)[] }[];
};

const isZoneTarget = (target: ZoneTargetLike) =>
  target.targetType === 'ZONE' &&
  target.targetValue !== null &&
  target.targetValue !== undefined;

/** A ZONE target with no zone id that still names its zone */
const namesZone = (target: ZoneTargetLike) =>
  target.targetType === 'ZONE' &&
  zoneReferenceSchema.safeParse(target.zoneReference).success;

function childrenOf(step: StepWithZoneTargets): StepWithZoneTargets[] {
  return [...(step.repeatBlock?.childSteps ?? []), ...(step.childSteps ?? [])];
}

/** Every zone id the workout's targets point to, repeats included */
export function zoneTargetIds(steps: StepWithZoneTargets[]): number[] {
  const ids = new Set<number>();
  const visit = (step: StepWithZoneTargets) => {
    for (const target of step.targets ?? [])
      if (isZoneTarget(target)) ids.add(target.targetValue!);
    childrenOf(step).forEach(visit);
  };
  steps.forEach(visit);
  return [...ids];
}

/** A copy of the steps with each target replaced by `map`'s targets */
function mapTargets<S extends StepWithZoneTargets>(
  steps: S[],
  map: (target: ZoneTargetLike) => ZoneTargetLike[],
): S[] {
  const mapStep = <T extends StepWithZoneTargets>(step: T): T => {
    const copy: T = { ...step };
    if (step.targets) copy.targets = step.targets.flatMap(map);
    if (step.childSteps) copy.childSteps = step.childSteps.map(mapStep);
    if (step.repeatBlock?.childSteps) {
      copy.repeatBlock = {
        ...step.repeatBlock,
        childSteps: step.repeatBlock.childSteps.map(mapStep),
      };
    }
    return copy;
  };
  return steps.map(mapStep);
}

/**
 * A ZONE target names one zone, in `targetValue`: the picker, the badges and
 * the watch exports read nothing else. AI-generated sessions could hold a
 * range of zone ids in `targetMin`/`targetMax` instead ("zones 2 to 3"),
 * which showed as two raw ids and escaped the remapping. Such a target keeps
 * its lower zone.
 */
export function singleZoneTargets<S extends StepWithZoneTargets>(
  steps: S[],
): S[] {
  return mapTargets(steps, (target) =>
    target.targetType === 'ZONE' &&
    (target.targetValue === null || target.targetValue === undefined) &&
    target.targetMin !== null &&
    target.targetMin !== undefined
      ? [
          {
            ...target,
            targetValue: target.targetMin,
            targetMin: null,
            targetMax: null,
          },
        ]
      : [target],
  );
}

/**
 * An athlete's zones of a type for a sport, in their order. Zones of one type
 * may be split by sport (running heart rate zones, then cycling ones), so the
 * position only means something among the zones of the session's sport. A
 * zone outside that sport falls back to its rank among all zones of its type.
 */
function rankedZones(
  zones: ZoneForMatching[],
  athleteId: number,
  type: string,
  sport: string | null | undefined,
) {
  const ofType = zones
    .filter((zone) => zone.athleteId === athleteId && zone.type === type)
    .sort((a, b) => a.index - b.index || a.trainingZoneId - b.trainingZoneId);
  const forSport = ofType.filter((zone) => zoneAppliesTo(zone, sport));
  return { ofType, forSport };
}

/**
 * For each zone id, the target athlete's zone at the same position: same
 * type, same sport, same rank. The athlete's own zones map to themselves;
 * unknown ids and zones without an equivalent map to null.
 *
 * `zones` holds the referenced zones, every zone of their owners, and every
 * zone of the target athlete.
 */
export function equivalentZones(
  zoneIds: number[],
  zones: ZoneForMatching[],
  targetAthleteId: number,
  sport: string | null | undefined,
): Map<number, number | null> {
  const byId = new Map(zones.map((zone) => [zone.trainingZoneId, zone]));
  const mapping = new Map<number, number | null>();
  for (const zoneId of zoneIds) {
    const source = byId.get(zoneId);
    if (!source) {
      mapping.set(zoneId, null);
      continue;
    }
    if (source.athleteId === targetAthleteId) {
      mapping.set(zoneId, zoneId);
      continue;
    }
    const from = rankedZones(zones, source.athleteId, source.type, sport);
    const to = rankedZones(zones, targetAthleteId, source.type, sport);
    const sportRank = from.forSport.indexOf(source);
    const match =
      sportRank >= 0
        ? to.forSport[sportRank]
        : to.ofType[from.ofType.indexOf(source)];
    mapping.set(zoneId, match?.trainingZoneId ?? null);
  }
  return mapping;
}

/** Zone ids can only be positive integers; anything else is no zone */
const isZoneId = (id: number) => Number.isInteger(id) && id > 0;

export type ZoneForResolution = ZoneForMatching & { name: string };

/**
 * The zones and metrics that resolution reads: the destination athletes'
 * zones, the referenced zones and every zone of their owners, and which
 * metric types each destination athlete has a value for.
 */
export type TargetContext = {
  zones: ZoneForResolution[];
  metrics: Map<number, Set<string>>;
};

export type ResolvedTargets<S> = { steps: S[]; missing: MissingTarget[] };

type TargetClient = Pick<PrismaService, 'trainingZone' | 'athleteMetric'>;

/** Two missing items are the same when this key is */
export const missingTargetKey = (item: MissingTarget) =>
  item.kind === 'metric'
    ? item.metricType
    : `${item.zoneType}:${zoneNameKey(item.name ?? '')}`;

/**
 * The athlete's zone a ZONE target means: the athlete's own zone if it is for
 * the sport, else the zone of the same type and name for the sport, else,
 * for targets saved before zones had names, the zone at the same rank.
 */
function destinationZone(
  target: ZoneTargetLike,
  context: TargetContext,
  athleteId: number,
  sport: string | null | undefined,
  sourceAthleteId: number | null,
): ZoneForResolution | MissingTarget {
  const zoneId = target.targetValue ?? null;
  const reference = zoneReferenceSchema.safeParse(target.zoneReference);
  const athleteZones = context.zones.filter(
    (zone) => zone.athleteId === athleteId,
  );
  const named = zoneForTarget(
    {
      targetType: WORKOUT_TARGET_TYPE.ZONE,
      targetValue: zoneId,
      zoneReference: reference.data,
    },
    athleteZones,
    sport,
  );
  if (named) return named;
  if (reference.success) {
    return {
      kind: 'zone',
      zoneType: reference.data.type,
      name: reference.data.name,
    };
  }

  if (zoneId === null) return { kind: 'zone', zoneType: null, name: null };
  const source = context.zones.find((zone) => zone.trainingZoneId === zoneId);
  // The athlete's own zone, but for another sport: no rank to look up
  if (source?.athleteId === athleteId) {
    return {
      kind: 'zone',
      zoneType: TRAINING_ZONE_TYPE[source.type],
      name: source.name,
    };
  }
  const match = equivalentZones([zoneId], context.zones, athleteId, sport).get(
    zoneId,
  );
  // Any zone id can be sent: naming one that is not the source athlete's
  // would reveal someone else's zones
  const known = source && source.athleteId === sourceAthleteId;
  return (
    context.zones.find((zone) => zone.trainingZoneId === match) ?? {
      kind: 'zone',
      zoneType: known ? TRAINING_ZONE_TYPE[source.type] : null,
      name: known ? source.name : null,
    }
  );
}

/**
 * The steps with each ZONE target pointing to the athlete's zone (its type
 * and name in `zoneReference`), and what the athlete lacks for the session:
 * zones without a match, and the metrics its percentage targets are relative
 * to. A workout sent to another athlete is refused while `missing` is not
 * empty; the targets it lists are left as they were. A missing zone is named only when
 * it belongs to the athlete or to `sourceAthleteId`, whose workout is copied.
 */
export function resolveTargets<S extends StepWithZoneTargets>(
  workoutSteps: S[],
  context: TargetContext,
  athleteId: number,
  sport: string | null | undefined,
  sourceAthleteId: number | null = null,
): ResolvedTargets<S> {
  const missing = new Map<string, MissingTarget>();
  const report = (item: MissingTarget) => {
    const key = missingTargetKey(item);
    if (!missing.has(key)) missing.set(key, item);
  };
  const metrics = context.metrics.get(athleteId);

  const steps = mapTargets(singleZoneTargets(workoutSteps), (target) => {
    if (isZoneTarget(target) || namesZone(target)) {
      const zone = destinationZone(
        target,
        context,
        athleteId,
        sport,
        sourceAthleteId,
      );
      if ('kind' in zone) {
        report(zone);
        return [target];
      }
      return [
        {
          ...target,
          targetValue: zone.trainingZoneId,
          zoneReference: zoneReferenceOf(zone),
        },
      ];
    }
    if (
      target.targetType !== 'ZONE' &&
      target.metricType &&
      !metrics?.has(target.metricType)
    )
      report({ kind: 'metric', metricType: target.metricType as METRIC_TYPE });
    return [target];
  });
  return { steps, missing: [...missing.values()] };
}

/**
 * The steps without ZONE targets pointing to a zone the athlete does not own:
 * a session never keeps another athlete's zone id. The step stays, open.
 */
export function withoutForeignZones<S extends StepWithZoneTargets>(
  steps: S[],
  context: TargetContext,
  athleteId: number,
): S[] {
  const owned = new Set(
    context.zones
      .filter((zone) => zone.athleteId === athleteId)
      .map((zone) => zone.trainingZoneId),
  );
  return mapTargets(steps, (target) =>
    isZoneTarget(target) && !owned.has(target.targetValue!) ? [] : [target],
  );
}

function allTargets(steps: StepWithZoneTargets[]): ZoneTargetLike[] {
  const targets: ZoneTargetLike[] = [];
  mapTargets(steps, (target) => {
    targets.push(target);
    return [target];
  });
  return targets;
}

function percentageMetrics(steps: StepWithZoneTargets[]): string[] {
  const types = allTargets(steps).flatMap((target) =>
    target.targetType !== 'ZONE' && target.metricType
      ? [target.metricType]
      : [],
  );
  return [...new Set(types)];
}

async function loadZones(
  prisma: TargetClient,
  athleteIds: number[],
  zoneIds: number[],
): Promise<ZoneForResolution[]> {
  const select = {
    trainingZoneId: true,
    athleteId: true,
    type: true,
    index: true,
    name: true,
    values: { select: { sports: true } },
  } as const;
  const valid = zoneIds.filter(isZoneId);
  const referenced = valid.length
    ? await prisma.trainingZone.findMany({
        where: { trainingZoneId: { in: valid } },
        select,
      })
    : [];
  const owners = [
    ...new Set([...athleteIds, ...referenced.map((zone) => zone.athleteId)]),
  ];
  return prisma.trainingZone.findMany({
    where: { athleteId: { in: owners } },
    select,
  });
}

/**
 * What `resolveTargets` needs to place these workouts on any of these
 * athletes, in at most three queries whatever their number.
 */
export async function loadTargetContext(
  prisma: TargetClient,
  athleteIds: number[],
  workouts: StepWithZoneTargets[][],
): Promise<TargetContext> {
  const zoneIds = [
    ...new Set(
      workouts.flatMap((steps) => zoneTargetIds(singleZoneTargets(steps))),
    ),
  ];
  const metricTypes = [...new Set(workouts.flatMap(percentageMetrics))];
  const needsZones =
    zoneIds.length > 0 ||
    workouts.some((steps) => allTargets(steps).some(namesZone));
  const [zones, known] = await Promise.all([
    needsZones ? loadZones(prisma, athleteIds, zoneIds) : [],
    metricTypes.length
      ? prisma.athleteMetric.findMany({
          where: {
            athleteId: { in: athleteIds },
            type: { in: metricTypes as MetricType[] },
          },
          distinct: ['athleteId', 'type'],
          select: { athleteId: true, type: true },
        })
      : [],
  ]);
  const metrics = new Map<number, Set<string>>();
  for (const { athleteId, type } of known) {
    const types = metrics.get(athleteId) ?? new Set<string>();
    metrics.set(athleteId, types.add(type));
  }
  return { zones, metrics };
}

/** `resolveTargets` for one athlete, loading what it needs */
export async function resolveTargetsForAthlete<S extends StepWithZoneTargets>(
  prisma: TargetClient,
  athleteId: number,
  sport: string | null | undefined,
  steps: S[],
  sourceAthleteId: number | null = null,
): Promise<ResolvedTargets<S>> {
  const context = await loadTargetContext(prisma, [athleteId], [steps]);
  return resolveTargets(steps, context, athleteId, sport, sourceAthleteId);
}
