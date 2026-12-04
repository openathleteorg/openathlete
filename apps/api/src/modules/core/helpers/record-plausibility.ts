import { RecordType } from '@openathlete/database';
import { SPORT_TYPE } from '@openathlete/shared';

interface PlausibleRecord {
  type: RecordType;
  distance?: number | null;
  duration?: number | null;
  value: number;
}

/**
 * Metres and a time about 3% under the world record, as GPS reads long. A faster "run" is a ride filed as a run, or a GPS jump: left in, it
 * would rewrite every curve built on the records.
 */
const FASTEST_RUN: [number, number][] = [
  [400, 42],
  [800, 98],
  [1000, 127],
  [1500, 200],
  [3000, 428],
  [5000, 733],
  [10000, 1525],
  [15000, 2385],
  [20000, 3200],
  [21097.5, 3350],
  [42195, 6955],
  [50000, 8700],
  [100000, 21000],
];

/**
 * Seconds and the highest watts held, well above what elites reach. The
 * short durations sit low on purpose: a single spiking sample (a glitching
 * sensor or a virtual-ride estimate held for a second) drags up the best
 * average over those windows, and no human holds it.
 */
const HIGHEST_POWER: [number, number][] = [
  [5, 1900],
  [15, 1700],
  [30, 1400],
  [60, 1150],
  [120, 900],
  [300, 680],
  [600, 680],
  [1200, 640],
  [1800, 620],
  [3600, 600],
  [7200, 550],
];

const HIGHEST_HEART_RATE = 230;
const RUNNING = new Set(['RUNNING', 'TRAIL_RUNNING']);
const CYCLING = new Set<string>([
  SPORT_TYPE.CYCLING,
  SPORT_TYPE.E_BIKE_RIDE,
  SPORT_TYPE.E_MOUNTAIN_BIKE_RIDE,
  SPORT_TYPE.GRAVEL_RIDE,
  SPORT_TYPE.HANDCYCLE,
  SPORT_TYPE.MOUNTAIN_BIKE_RIDE,
  SPORT_TYPE.VELOMOBILE,
  SPORT_TYPE.VIRTUAL_RIDE,
]);

/**
 * m/s, about 150 km/h. Beyond any human on a bike, even in a full sprint
 * descent: a "segment" faster than this is a GPS fix or a virtual-course
 * jump, where the route's distance leaps without the time following. Left
 * in, it would rewrite every curve built on the records.
 */
const MAX_CYCLING_SPEED = 41;

const lookup = (table: [number, number][], key: number | null | undefined) =>
  table.find(([at]) => at === key)?.[1];

/** Whether a human could have set this record */
export function isPlausibleRecord(
  { type, distance, duration, value }: PlausibleRecord,
  sport: string,
): boolean {
  if (type === 'HEARTRATE') return value <= HIGHEST_HEART_RATE;
  if (type === 'POWER') {
    return value <= (lookup(HIGHEST_POWER, duration) ?? Infinity);
  }
  if (type === 'SPEED' && RUNNING.has(sport)) {
    return value >= (lookup(FASTEST_RUN, distance) ?? 0);
  }
  if (type === 'SPEED' && CYCLING.has(sport)) {
    if (distance == null || distance <= 0 || value <= 0) return true;
    return distance / value <= MAX_CYCLING_SPEED;
  }
  return true;
}
