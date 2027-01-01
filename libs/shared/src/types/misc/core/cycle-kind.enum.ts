import { SPORT_TYPE } from './sport-type.enum';

/**
 * What a cycle stands for, matching Prisma CycleKind: a training block, or a
 * period the athlete cannot train.
 */
export enum CYCLE_KIND {
  TRAINING = 'TRAINING',
  TRAVEL = 'TRAVEL',
  ILLNESS = 'ILLNESS',
  INJURY = 'INJURY',
  /** Cannot train, without saying why */
  UNAVAILABLE = 'UNAVAILABLE',
}

/** Kinds that mark a period without training, or with some sports only */
export const UNAVAILABLE_CYCLE_KINDS = [
  CYCLE_KIND.TRAVEL,
  CYCLE_KIND.ILLNESS,
  CYCLE_KIND.INJURY,
  CYCLE_KIND.UNAVAILABLE,
] as const;

/** What decides which sports a period leaves possible */
export interface PeriodSports {
  kind: `${CYCLE_KIND}`;
  /** Absent from periods cached before the field existed */
  allowedSports?: readonly `${SPORT_TYPE}`[];
}

/**
 * Whether a sport can still be done during a period. The match is exact:
 * someone who can run on the road may not be able to run trails.
 */
export function periodAllowsSport(
  { kind, allowedSports }: PeriodSports,
  sport: `${SPORT_TYPE}`,
): boolean {
  return (
    kind === CYCLE_KIND.TRAINING || (allowedSports?.includes(sport) ?? false)
  );
}
