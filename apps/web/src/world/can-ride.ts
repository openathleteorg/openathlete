import { SPORT_TYPE } from '@openathlete/shared';

/** Sessions that can be ridden on a trainer */
const RIDE_SPORTS = new Set<SPORT_TYPE>([
  SPORT_TYPE.CYCLING,
  SPORT_TYPE.VIRTUAL_RIDE,
  SPORT_TYPE.GRAVEL_RIDE,
  SPORT_TYPE.MOUNTAIN_BIKE_RIDE,
]);

/**
 * Whether this browser can talk to trainers: Web Bluetooth (Chrome, Edge,
 * Opera, Android; not Safari, Firefox or iOS yet).
 */
export const isWorldAvailable = () =>
  typeof navigator !== 'undefined' && 'bluetooth' in navigator;

/** A ride with steps: World can drive it */
export const isRideableSession = (sport: SPORT_TYPE, stepCount: number) =>
  RIDE_SPORTS.has(sport) && stepCount > 0;

/**
 * Whether to offer World for a session: rideable, in a browser that can
 * reach the trainer. Kept apart from the world itself so the app's pages do
 * not load it.
 */
export const canRideInWorld = (sport: SPORT_TYPE, stepCount: number) =>
  isRideableSession(sport, stepCount) && isWorldAvailable();
