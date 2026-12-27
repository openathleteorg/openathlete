import {
  type CreateWorkoutStepDto,
  type RouteCandidateDto,
  SPORT_TYPE,
  type StepZoneLike,
  calculateWorkoutDistance,
  calculateWorkoutDuration,
  defaultSpeedForSport,
} from '@openathlete/shared';

import { DEFAULT_SETTINGS, type PlannerSettings } from './planner-settings';
import {
  type SessionWishes,
  ascentAround,
  readSessionWishes,
} from './session-words';

/** What a route is planned from: a stored session, or one in the form */
export interface PlannedSession {
  name: string;
  description?: string | null;
  sport: SPORT_TYPE;
  /** Metres */
  goalDistance?: number | null;
  /** Seconds */
  goalDuration?: number | null;
  /** Metres */
  goalElevationGain?: number | null;
  steps: CreateWorkoutStepDto[];
}

/** What is known of the session's athlete */
export interface SessionAthlete {
  metrics?: Record<string, { value: number }>;
  zones?: StepZoneLike[];
  /** Their latest runs of this sport */
  runs: Pick<RouteCandidateDto, 'averageSpeed'>[];
}

/** Metres, and where they come from */
export type SessionLength = { metres: number } & (
  | { from: 'goal' | 'workout' }
  /** `speed` in m/s; `usual` when it is the athlete's own */
  | { from: 'duration'; duration: number; speed: number; usual: boolean }
);

export interface SessionPreset {
  settings: PlannerSettings;
  length: SessionLength | null;
  ascent:
    (NonNullable<SessionWishes['ascent']> & { from: 'goal' | 'text' }) | null;
  /** Trails, because of the sport */
  trailSport: boolean;
  /** Read from the session's text */
  words: string[];
}

/** Fewer runs say little about a usual pace */
const MIN_RUNS = 3;
/** m/s; a watch left on, or a drive home */
const RUNNING_SPEEDS = { min: 1.2, max: 7 };

const leavesOf = (steps: CreateWorkoutStepDto[]): CreateWorkoutStepDto[] =>
  steps.flatMap((step) =>
    step.repeatBlock ? (step.repeatBlock.childSteps ?? []) : [step],
  );

/** The middle one of the athlete's latest runs, in m/s */
export function usualSpeed(runs: SessionAthlete['runs']): number | null {
  const speeds = runs
    .map(({ averageSpeed }) => averageSpeed)
    .filter((speed) => speed > RUNNING_SPEEDS.min && speed < RUNNING_SPEEDS.max)
    .sort((a, b) => a - b);
  return speeds.length < MIN_RUNS
    ? null
    : speeds[Math.floor(speeds.length / 2)];
}

function lengthOf(
  { goalDistance, goalDuration, sport, steps }: PlannedSession,
  { metrics, zones, runs }: SessionAthlete,
): SessionLength | null {
  if (goalDistance) return { metres: goalDistance, from: 'goal' };

  // Steps with only a time say no more than the session's duration does
  const paced = leavesOf(steps).some(
    ({ durationType, targets }) =>
      durationType === 'DISTANCE' || !!targets?.length,
  );
  const metres =
    paced && calculateWorkoutDistance({ steps }, metrics, sport, zones);
  if (metres) return { metres, from: 'workout' };

  const duration =
    goalDuration || calculateWorkoutDuration({ steps }, metrics, sport);
  if (!duration) return null;
  const usual = usualSpeed(runs);
  const speed = usual ?? defaultSpeedForSport(sport);
  return {
    metres: duration * speed,
    from: 'duration',
    duration,
    speed,
    usual: usual !== null,
  };
}

/** The planner's form as the session describes the run, all to be changed */
export function sessionPreset(
  session: PlannedSession,
  athlete: SessionAthlete,
  /** Metres in the user's units */
  unit: { distance: number; elevation: number },
): SessionPreset {
  const wishes = readSessionWishes([
    session.name,
    session.description ?? '',
    ...session.steps.flatMap((step) =>
      [step, ...(step.repeatBlock?.childSteps ?? [])].flatMap(
        ({ name, notes }) => [name ?? '', notes ?? ''],
      ),
    ),
  ]);
  const length = lengthOf(session, athlete);
  const ascent = session.goalElevationGain
    ? { ...ascentAround(session.goalElevationGain), from: 'goal' as const }
    : wishes.ascent
      ? { ...wishes.ascent, from: 'text' as const }
      : null;
  const trailSport = session.sport === SPORT_TYPE.TRAIL_RUNNING;
  const height = (metres: number | undefined) =>
    metres === undefined ? '' : String(Math.round(metres / unit.elevation));

  return {
    settings: {
      ...DEFAULT_SETTINGS,
      ...(length && {
        distance: String(Math.round((length.metres / unit.distance) * 10) / 10),
      }),
      trail: trailSport || wishes.trail,
      green: wishes.green,
      surfaces: wishes.surfaces,
      terrain: ascent ? 'custom' : (wishes.terrain ?? 'any'),
      minAscent: height(ascent?.min),
      maxAscent: height(ascent?.max),
    },
    length,
    ascent,
    trailSport,
    words: wishes.words,
  };
}
