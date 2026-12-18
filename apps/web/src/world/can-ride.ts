import { Capacitor } from '@capacitor/core';

import { SPORT_TYPE } from '@openathlete/shared';

/** Sessions that can be ridden on a trainer */
const RIDE_SPORTS = new Set<SPORT_TYPE>([
  SPORT_TYPE.CYCLING,
  SPORT_TYPE.VIRTUAL_RIDE,
  SPORT_TYPE.GRAVEL_RIDE,
  SPORT_TYPE.MOUNTAIN_BIKE_RIDE,
]);

/** A phone or a tablet, whatever its browser says of its screen */
function isHandheld(): boolean {
  if (typeof navigator === 'undefined') return false;
  const hinted = (navigator as { userAgentData?: { mobile?: boolean } })
    .userAgentData?.mobile;
  if (hinted) return true;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) return true;
  // An iPad asking for the desktop site calls itself a Mac
  return /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
}

/**
 * World is a desktop beta for now: the iOS and Android apps and the
 * browsers of phones and tablets do not show it at all. Their Bluetooth
 * code stays (see devices/native-bluetooth.ts), ready for the day it opens.
 */
export const isWorldHidden = () => Capacitor.isNativePlatform() || isHandheld();

/**
 * Whether World can talk to trainers here: a computer's browser with Web
 * Bluetooth (Chrome, Edge, Opera; not Safari or Firefox).
 */
export const isWorldAvailable = () =>
  !isWorldHidden() &&
  typeof navigator !== 'undefined' &&
  'bluetooth' in navigator;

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
