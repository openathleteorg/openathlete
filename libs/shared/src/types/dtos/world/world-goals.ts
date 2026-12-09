/**
 * What brings a rider back to World, week after week: a level that grows
 * with every Spark ever earned (riding, records, badges: effort, never
 * money), a weekly streak, and three challenges a week, the same for
 * everyone. Shared so the server decides with the very numbers the game
 * shows. Weeks run Monday 00:00 to Monday 00:00, and the functions here
 * count them in UTC: the server hands them the rider's wall clock read as
 * UTC, so each rider's days and weeks are those of their own time zone.
 */

export const MAX_LEVEL = 50;

/**
 * Lifetime Sparks a level starts at. At about 7 Sparks a minute (an
 * endurance ride), level 2 comes in the first ride, 10 after some 12 hours,
 * 20 after 40, 50 after 180.
 */
export function levelFloor(level: number): number {
  if (level <= 1) return 0;
  return Math.round((150 * (level - 1) ** 1.6) / 10) * 10;
}

export interface WorldLevel {
  level: number;
  /** Lifetime Sparks the level started at, and the next starts at */
  floor: number;
  /** null at the top level */
  next: number | null;
}

export function levelOf(lifetime: number): WorldLevel {
  let level = 1;
  while (level < MAX_LEVEL && lifetime >= levelFloor(level + 1)) level += 1;
  return {
    level,
    floor: levelFloor(level),
    next: level < MAX_LEVEL ? levelFloor(level + 1) : null,
  };
}

/** A week counts for the streak with this many days ridden */
export const STREAK_DAYS_PER_WEEK = 2;
/** A day counts with this much riding, s */
export const STREAK_DAY_MIN_S = 15 * 60;
/** The week's goal reached */
export const SPARKS_WEEK_GOAL = 100;

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** A Monday, 00:00 UTC: weeks are counted from it */
const FIRST_MONDAY = Date.UTC(2024, 0, 1);

/** The Monday 00:00 UTC starting the week of a date */
export function weekStart(date: Date): Date {
  const day = Math.floor(date.getTime() / DAY_MS) * DAY_MS;
  const weekday = (new Date(day).getUTCDay() + 6) % 7;
  return new Date(day - weekday * DAY_MS);
}

/** Weeks since the first Monday: the same number for everyone */
export const weekIndex = (date: Date) =>
  Math.round((weekStart(date).getTime() - FIRST_MONDAY) / WEEK_MS);

/** The day of a date, 00:00 UTC */
export const dayOf = (date: Date) =>
  new Date(Math.floor(date.getTime() / DAY_MS) * DAY_MS);

export const WORLD_CHALLENGE_KINDS = [
  'distance',
  'time',
  'ascent',
  'climbs',
  'sprints',
  'days',
] as const;
export type WorldChallengeKind = (typeof WORLD_CHALLENGE_KINDS)[number];

export interface WorldChallengeDef {
  kind: WorldChallengeKind;
  /** m, s, or a count */
  target: number;
  sparks: number;
}

/**
 * Three pools: how much, where, how often. Each week takes one challenge
 * from each, in turns that do not line up, so the weeks differ.
 */
const POOLS: WorldChallengeDef[][] = [
  [
    { kind: 'distance', target: 60_000, sparks: 150 },
    { kind: 'time', target: 2 * 3600, sparks: 120 },
    { kind: 'distance', target: 100_000, sparks: 250 },
    { kind: 'time', target: 3 * 3600, sparks: 200 },
  ],
  [
    { kind: 'ascent', target: 600, sparks: 120 },
    { kind: 'climbs', target: 4, sparks: 120 },
    { kind: 'ascent', target: 1200, sparks: 250 },
    { kind: 'climbs', target: 8, sparks: 200 },
    { kind: 'ascent', target: 900, sparks: 180 },
  ],
  [
    { kind: 'days', target: 3, sparks: 150 },
    { kind: 'sprints', target: 6, sparks: 120 },
    { kind: 'sprints', target: 12, sparks: 200 },
  ],
];

export interface WorldChallengeOfWeek extends WorldChallengeDef {
  /** `${week}:${kind}:${target}`: done once */
  id: string;
}

/** The week's three challenges, the same for every rider */
export function weekChallenges(date: Date): WorldChallengeOfWeek[] {
  const index = weekIndex(date);
  return POOLS.map((pool) => {
    const def = pool[((index % pool.length) + pool.length) % pool.length];
    return { ...def, id: `${index}:${def.kind}:${def.target}` };
  });
}

/** What a week's riding adds up to, for the challenges */
export interface WorldWeekTally {
  distanceM: number;
  ridingS: number;
  ascentM: number;
  climbs: number;
  sprints: number;
  /** Days with at least STREAK_DAY_MIN_S of riding */
  days: number;
}

export function challengeProgress(
  kind: WorldChallengeKind,
  tally: WorldWeekTally,
): number {
  switch (kind) {
    case 'distance':
      return tally.distanceM;
    case 'time':
      return tally.ridingS;
    case 'ascent':
      return tally.ascentM;
    case 'climbs':
      return tally.climbs;
    case 'sprints':
      return tally.sprints;
    case 'days':
      return tally.days;
  }
}

/**
 * Weeks in a row the goal was reached, from the days ridden (each the
 * Monday-based week index of a day that counted). The week under way
 * breaks nothing until it is over.
 */
export function streakOf(countedDays: Date[], now: Date): number {
  const perWeek = new Map<number, number>();
  for (const day of countedDays) {
    const week = weekIndex(day);
    perWeek.set(week, (perWeek.get(week) ?? 0) + 1);
  }
  const done = (week: number) =>
    (perWeek.get(week) ?? 0) >= STREAK_DAYS_PER_WEEK;
  const current = weekIndex(now);
  let streak = done(current) ? 1 : 0;
  for (let week = current - 1; done(week); week -= 1) streak += 1;
  return streak;
}

export interface WorldChallengeState extends WorldChallengeOfWeek {
  progress: number;
  done: boolean;
}

export interface WorldWeek {
  /** When the week ends and the challenges change, ISO */
  endsAt: string;
  /** Days ridden this week, and how many the goal asks */
  days: number;
  goalDays: number;
  /** Weeks in a row with the goal reached */
  streak: number;
  challenges: WorldChallengeState[];
}

/** A goal reached, paid at once: for the game to celebrate */
export interface WorldCompleted {
  id: string;
  /** A challenge of the week, or the week's goal */
  kind: WorldChallengeKind | 'week';
  target: number;
  sparks: number;
}
