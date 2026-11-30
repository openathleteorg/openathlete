import { UnprocessableEntityException } from '@nestjs/common';

import {
  AthleteMissingTargets,
  MISSING_ATHLETE_TARGETS_ERROR,
  MissingAthleteTargetsError,
  MissingTarget,
} from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  StepWithZoneTargets,
  loadTargetContext,
  missingTargetKey,
  resolveTargets,
} from './workout-zones';

type RefusalClient = Pick<
  PrismaService,
  'trainingZone' | 'athleteMetric' | 'athlete'
>;

/** A workout about to be written on an athlete's session */
export type Placement<S> = {
  athleteId: number;
  sport: string | null | undefined;
  steps: S[];
  /** The athlete whose session the workout is copied from, when known */
  sourceAthleteId?: number | null;
};

/** One missing item in words, free of personal data: fit for logs */
export const describeMissingTarget = (item: MissingTarget) => {
  if (item.kind === 'metric') return `metric ${item.metricType}`;
  if (item.name === null) return 'a zone that no longer exists';
  return `${item.zoneType ?? ''} zone "${item.name}"`.trim();
};

/** One line per athlete saying what they lack */
export const missingTargetLines = (athletes: AthleteMissingTargets[]) =>
  athletes.map(
    (athlete) =>
      `${`${athlete.firstName} ${athlete.lastName}`.trim()} (athlete ${athlete.athleteId}) lacks: ${athlete.missing.map(describeMissingTarget).join(', ')}.`,
  );

/** The refusal in words, for MCP tools and AI models that read text */
export function describeMissingTargets(
  athletes: AthleteMissingTargets[],
): string {
  return `Nothing was written. ${missingTargetLines(athletes).join(' ')}`;
}

/** The 422 `MISSING_ATHLETE_TARGETS`, whose body the web app parses */
export class MissingAthleteTargetsException extends UnprocessableEntityException {
  constructor(readonly athletes: AthleteMissingTargets[]) {
    super({
      statusCode: 422,
      code: MISSING_ATHLETE_TARGETS_ERROR,
      message: describeMissingTargets(athletes),
      athletes,
    } satisfies MissingAthleteTargetsError);
  }
}

/** What each athlete lacks across their placements, in placement order */
export function missingByAthlete(
  results: { athleteId: number; missing: MissingTarget[] }[],
): Map<number, MissingTarget[]> {
  const byAthlete = new Map<number, Map<string, MissingTarget>>();
  for (const { athleteId, missing } of results) {
    if (!missing.length) continue;
    const items = byAthlete.get(athleteId) ?? new Map<string, MissingTarget>();
    for (const item of missing) {
      const key = missingTargetKey(item);
      if (!items.has(key)) items.set(key, item);
    }
    byAthlete.set(athleteId, items);
  }
  return new Map(
    [...byAthlete].map(([athleteId, items]) => [
      athleteId,
      [...items.values()],
    ]),
  );
}

/** The exception for these athletes, with their names */
export async function missingTargetsException(
  prisma: Pick<PrismaService, 'athlete'>,
  missing: Map<number, MissingTarget[]>,
): Promise<MissingAthleteTargetsException> {
  const named = await prisma.athlete.findMany({
    where: { athleteId: { in: [...missing.keys()] } },
    select: {
      athleteId: true,
      user: { select: { firstName: true, lastName: true } },
    },
  });
  const names = new Map(named.map((a) => [a.athleteId, a.user]));
  return new MissingAthleteTargetsException(
    [...missing].map(([athleteId, items]) => ({
      athleteId,
      firstName: names.get(athleteId)?.firstName ?? '',
      lastName: names.get(athleteId)?.lastName ?? '',
      missing: items,
    })),
  );
}

/**
 * Each placement's steps with targets resolved for its athlete, in order, and
 * what each athlete lacks. Loads what it needs once for all placements.
 */
export async function resolvePlacements<S extends StepWithZoneTargets>(
  prisma: Pick<PrismaService, 'trainingZone' | 'athleteMetric'>,
  placements: Placement<S>[],
): Promise<{ steps: S[][]; missing: Map<number, MissingTarget[]> }> {
  const context = await loadTargetContext(
    prisma,
    [...new Set(placements.map((p) => p.athleteId))],
    placements.map((p) => p.steps),
  );
  const results = placements.map((p) => ({
    athleteId: p.athleteId,
    ...resolveTargets(
      p.steps,
      context,
      p.athleteId,
      p.sport,
      p.sourceAthleteId,
    ),
  }));
  return {
    steps: results.map((result) => result.steps),
    missing: missingByAthlete(results),
  };
}

/**
 * Each placement's steps with targets resolved for its athlete, in order.
 * Throws `MissingAthleteTargetsException` listing what every athlete lacks
 * when any lacks something: call it before writing anything.
 */
export async function resolveTargetsOrRefuse<S extends StepWithZoneTargets>(
  prisma: RefusalClient,
  placements: Placement<S>[],
): Promise<S[][]> {
  const { steps, missing } = await resolvePlacements(prisma, placements);
  if (missing.size) throw await missingTargetsException(prisma, missing);
  return steps;
}

/** `resolveTargetsOrRefuse` for one workout on one athlete */
export async function resolveStepsOrRefuse<S extends StepWithZoneTargets>(
  prisma: RefusalClient,
  athleteId: number,
  sport: string | null | undefined,
  steps: S[],
  sourceAthleteId: number | null = null,
): Promise<S[]> {
  const [resolved] = await resolveTargetsOrRefuse(prisma, [
    { athleteId, sport, steps, sourceAthleteId },
  ]);
  return resolved;
}
