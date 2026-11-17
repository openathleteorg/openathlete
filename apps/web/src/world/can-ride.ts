import { SPORT_TYPE } from '@openathlete/shared';

/** Sessions that can be ridden on a trainer */
const RIDE_SPORTS = new Set<SPORT_TYPE>([
  SPORT_TYPE.CYCLING,
  SPORT_TYPE.VIRTUAL_RIDE,
  SPORT_TYPE.GRAVEL_RIDE,
  SPORT_TYPE.MOUNTAIN_BIKE_RIDE,
]);

/**
 * Whether to offer World for a session: a ride with steps, in a browser
 * with Web Bluetooth (Chrome, Edge, Opera; not Safari, Firefox or iOS yet).
 * Kept apart from the world itself so the details page does not load it.
 */
export function canRideInWorld(sport: SPORT_TYPE, stepCount: number): boolean {
  return (
    RIDE_SPORTS.has(sport) &&
    stepCount > 0 &&
    typeof navigator !== 'undefined' &&
    'bluetooth' in navigator
  );
}
