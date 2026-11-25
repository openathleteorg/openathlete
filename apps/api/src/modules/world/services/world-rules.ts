import {
  SPARKS_CREDIT_WINDOW_MIN,
  SPARKS_MAX_PER_DAY,
  SPARKS_MAX_PER_MINUTE,
  SPARKS_MIN_PER_RIDING_MINUTE,
  SPARKS_RECORD_MIN_GAIN,
  WORLD_ROUTE_LENGTHS,
  WORLD_SEGMENTS,
  type WorldCreditDto,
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
export function creditCap(
  lastCreditAt: Date | null,
  now: Date,
  /** Sparks riding already earned today */
  today = 0,
): number {
  if (!lastCreditAt) return 0;
  const minutes = Math.min(
    SPARKS_CREDIT_WINDOW_MIN,
    Math.max(0, (now.getTime() - lastCreditAt.getTime()) / 60000),
  );
  return Math.max(
    0,
    Math.min(
      Math.floor(minutes * SPARKS_MAX_PER_MINUTE),
      SPARKS_MAX_PER_DAY - today,
    ),
  );
}

/**
 * Whether a time under the rider's best earns Sparks: the first on a
 * segment does, a later one only when it beats the best by a real margin
 */
export function paidRecord(timeMs: number, bestMs: number | null): boolean {
  return bestMs === null || timeMs <= bestMs * (1 - SPARKS_RECORD_MIN_GAIN);
}

/** Fastest a ride's average can be over a minute or more, m/s (90 km/h) */
const RIDE_MAX_MS = 25;
/** Most a rider climbs in an hour, m (a pro on a long climb: 1800) */
const RIDE_MAX_VAM = 2600;

/**
 * What a credit's riding may count for the week: no more riding than the
 * time since the last credit (held to the window) and than the Sparks
 * credited with it stand for (a bike left standing earns none, and counts
 * for nothing), no more distance and climbing than that riding allows
 */
export function heldRiding(
  dto: Pick<WorldCreditDto, 'ridingS' | 'distanceM' | 'ascentM'>,
  lastCreditAt: Date | null,
  now: Date,
  /** Sparks credited with this riding; all of it counts when left out */
  credited = Infinity,
): { ridingS: number; distanceM: number; ascentM: number } {
  if (!lastCreditAt) return { ridingS: 0, distanceM: 0, ascentM: 0 };
  const since = Math.min(
    SPARKS_CREDIT_WINDOW_MIN * 60,
    Math.max(0, (now.getTime() - lastCreditAt.getTime()) / 1000),
  );
  const ridingS = Math.min(
    dto.ridingS,
    since,
    (credited / SPARKS_MIN_PER_RIDING_MINUTE) * 60,
  );
  return {
    ridingS: Math.round(ridingS),
    distanceM: Math.round(Math.min(dto.distanceM, ridingS * RIDE_MAX_MS)),
    ascentM: Math.round(Math.min(dto.ascentM, (ridingS / 3600) * RIDE_MAX_VAM)),
  };
}

/** Fastest average a sprint can be ridden at, m/s (about 80 km/h) */
const SPRINT_MAX_MS = 22;
/** Fastest a climb can be ridden at, m/s, and climbed, m/h of height */
const CLIMB_MAX_MS = 16;
const CLIMB_MAX_VAM = 2600;

/**
 * Whether a segment's time is one a rider could have ridden. The segment
 * is the island's (its length and gain are the server's, never the
 * client's): a made-up one is refused
 */
export function plausibleEffort(segmentId: string, timeMs: number): boolean {
  const known = WORLD_SEGMENTS[segmentId];
  if (!known) return false;
  const [lengthM, gainM] = known;
  const seconds = timeMs / 1000;
  const speed = lengthM / seconds;
  if (segmentId.startsWith('sprint:')) return speed <= SPRINT_MAX_MS;
  const vam = (Math.max(0, gainM) / seconds) * 3600;
  return speed <= CLIMB_MAX_MS && vam <= CLIMB_MAX_VAM;
}

/**
 * A segment is ridden one way: riding it again takes at least its time
 * and the way back. A second time sooner than the first took is a replay
 */
export function replayedEffort(
  timeMs: number,
  lastAt: Date | null,
  now: Date,
): boolean {
  return lastAt !== null && now.getTime() - lastAt.getTime() < timeMs;
}

/**
 * A badge is one of the island's routes ridden in full: all its length,
 * at a speed a rider holds (90 km/h on average at the very most)
 */
export function plausibleRoute(
  routeId: string,
  distanceM: number,
  movingS: number,
): boolean {
  const lengthM = WORLD_ROUTE_LENGTHS[routeId];
  if (!lengthM) return false;
  return distanceM >= lengthM * 0.98 && movingS >= lengthM / RIDE_MAX_MS;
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
