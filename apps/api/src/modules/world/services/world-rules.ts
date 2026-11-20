import {
  SPARKS_CREDIT_WINDOW_MIN,
  SPARKS_MAX_PER_MINUTE,
  type WorldEffortDto,
} from '@openathlete/shared';

/**
 * World's rules a server holds, whatever a client claims: pure, so each is
 * tested with chosen numbers.
 */

/**
 * The Sparks a credit may add: what the effort of the time since the last
 * credit can have earned at most (held to a window). A client claiming
 * more gets this much
 */
export function creditCap(lastCreditAt: Date | null, now: Date): number {
  if (!lastCreditAt) return 0;
  const minutes = Math.min(
    SPARKS_CREDIT_WINDOW_MIN,
    Math.max(0, (now.getTime() - lastCreditAt.getTime()) / 60000),
  );
  return Math.floor(minutes * SPARKS_MAX_PER_MINUTE);
}

/** Fastest average a sprint can be ridden at, m/s (about 80 km/h) */
const SPRINT_MAX_MS = 22;
/** Fastest a climb can be ridden at, m/s, and climbed, m/h of height */
const CLIMB_MAX_MS = 16;
const CLIMB_MAX_VAM = 2600;

/** Whether a segment's time is one a rider could have ridden */
export function plausibleEffort(effort: WorldEffortDto): boolean {
  const seconds = effort.timeMs / 1000;
  const speed = effort.distanceM / seconds;
  if (effort.segmentId.startsWith('sprint:')) return speed <= SPRINT_MAX_MS;
  const vam = (Math.max(0, effort.gainM) / seconds) * 3600;
  return speed <= CLIMB_MAX_MS && vam <= CLIMB_MAX_VAM;
}

/**
 * A badge is a route ridden in full: all its length, at a speed a rider
 * holds (90 km/h on average at the very most)
 */
export function plausibleRoute(
  distanceM: number,
  movingS: number,
  lengthM: number,
): boolean {
  return distanceM >= lengthM * 0.98 && movingS >= lengthM / 25;
}

/** A time's rank among the riders' bests (fastest first): 1 + those faster */
export function rankOf(times: number[], timeMs: number): number {
  let faster = 0;
  for (const time of times) if (time < timeMs) faster += 1;
  return faster + 1;
}

/** As shown on a leaderboard: the first name and the initial of the last */
export function riderName(firstName: string, lastName: string): string {
  const first = firstName.trim();
  const initial = lastName.trim().charAt(0);
  return (initial ? `${first} ${initial}.` : first).slice(0, 40);
}
