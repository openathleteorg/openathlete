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

/** Seconds and the highest watts held, well above what elites reach */
const HIGHEST_POWER: [number, number][] = [
  [5, 2800],
  [15, 2400],
  [30, 1800],
  [60, 1300],
  [120, 1000],
  [300, 750],
  [600, 680],
  [1200, 640],
  [1800, 620],
  [3600, 600],
  [7200, 550],
];

/**
 * Seconds and the most metres climbed per hour. The half hour comes from
 * the vertical kilometre record: Rémi Bonnet climbed the 1,000 m of the
 * Kilomètre Vertical de Fully in 27:21 (October 2025), about 2,190 m/h.
 * The other durations follow it with a margin, as shorter efforts are
 * faster and longer ones slower. Faster is a lift, a car or an altimeter
 * jump.
 */
const HIGHEST_VERTICAL_SPEED: [number, number][] = [
  [300, 2600],
  [600, 2400],
  [1200, 2300],
  [1800, 2200],
  [3600, 2000],
  [7200, 1700],
];

/**
 * The short durations of a ride on a trainer sit lower: one spiking sample
 * (a glitching trainer, an estimate held for a second) drags up the best
 * average over those windows, and a track sprinter's 5 s is not ridden on
 * a virtual course. Every other sport keeps the ceilings above, so that no real
 * sprint is refused.
 */
const HIGHEST_VIRTUAL_POWER: [number, number][] = [
  [5, 1900],
  [15, 1700],
  [30, 1400],
  [60, 1150],
  [120, 900],
  [300, 680],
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
  SPORT_TYPE.VIRTUAL_RIDE,
]);

/**
 * m/s, about 126 km/h, as an average over a record distance (400 m at the
 * shortest). The fastest descents of the professional peloton touch 130 km/h
 * for an instant, never over 400 m. Beyond it, a "segment" is a GPS fix or a
 * virtual-course jump, where the route's distance leaps without the time
 * following. Velomobiles are left out: a faired one can hold more downhill.
 * The whole record is refused, the real effort behind it included: a missing
 * record is easier to live with than a curve built on a jump.
 */
const MAX_CYCLING_SPEED = 35;

const lookup = (table: [number, number][], key: number | null | undefined) =>
  table.find(([at]) => at === key)?.[1];

/** The most metres an hour a human climbs over this many seconds */
export function highestVerticalSpeed(duration: number): number {
  // No record is kept at other durations
  return lookup(HIGHEST_VERTICAL_SPEED, duration) ?? 0;
}

/** Whether a distance and elapsed time exceed the cycling speed limit. */
export function isPlausibleCyclingSpeed(
  distance: number | null | undefined,
  elapsed: number,
  sport: string,
): boolean {
  if (!CYCLING.has(sport) || distance == null || distance <= 0 || elapsed <= 0)
    return true;
  return distance / elapsed <= MAX_CYCLING_SPEED;
}

/** Whether a human could have set this record */
export function isPlausibleRecord(
  { type, distance, duration, value }: PlausibleRecord,
  sport: string,
): boolean {
  if (type === 'HEARTRATE') return value <= HIGHEST_HEART_RATE;
  if (type === 'VERTICAL_SPEED') {
    return duration != null && value <= highestVerticalSpeed(duration);
  }
  if (type === 'POWER') {
    const ceiling =
      (sport === SPORT_TYPE.VIRTUAL_RIDE
        ? lookup(HIGHEST_VIRTUAL_POWER, duration)
        : undefined) ?? lookup(HIGHEST_POWER, duration);
    return value <= (ceiling ?? Infinity);
  }
  if (type === 'SPEED' && RUNNING.has(sport)) {
    return value >= (lookup(FASTEST_RUN, distance) ?? 0);
  }
  if (type === 'SPEED') return isPlausibleCyclingSpeed(distance, value, sport);
  return true;
}
