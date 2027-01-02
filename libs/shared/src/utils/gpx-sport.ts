import { SPORT_TYPE } from '../types/misc';

// <type> values written by Garmin, Strava, Komoot, Wahoo and others.
const GPX_SPORTS: Record<string, SPORT_TYPE> = {
  running: SPORT_TYPE.RUNNING,
  run: SPORT_TYPE.RUNNING,
  street_running: SPORT_TYPE.RUNNING,
  track_running: SPORT_TYPE.RUNNING,
  treadmill_running: SPORT_TYPE.RUNNING,
  trail_running: SPORT_TYPE.TRAIL_RUNNING,
  cycling: SPORT_TYPE.CYCLING,
  biking: SPORT_TYPE.CYCLING,
  ride: SPORT_TYPE.CYCLING,
  road_biking: SPORT_TYPE.CYCLING,
  road_cycling: SPORT_TYPE.CYCLING,
  mountain_biking: SPORT_TYPE.MOUNTAIN_BIKE_RIDE,
  mountain_bike_ride: SPORT_TYPE.MOUNTAIN_BIKE_RIDE,
  mtb: SPORT_TYPE.MOUNTAIN_BIKE_RIDE,
  gravel_ride: SPORT_TYPE.GRAVEL_RIDE,
  gravel_cycling: SPORT_TYPE.GRAVEL_RIDE,
  gravel_biking: SPORT_TYPE.GRAVEL_RIDE,
  e_mountain_bike_ride: SPORT_TYPE.E_MOUNTAIN_BIKE_RIDE,
  e_bike_ride: SPORT_TYPE.E_BIKE_RIDE,
  hiking: SPORT_TYPE.HIKING,
  hike: SPORT_TYPE.HIKING,
  walking: SPORT_TYPE.WALK,
  walk: SPORT_TYPE.WALK,
  swimming: SPORT_TYPE.SWIMMING,
  open_water_swimming: SPORT_TYPE.SWIMMING,
  rowing: SPORT_TYPE.ROWING,
  kayaking: SPORT_TYPE.KAYAKING,
  cross_country_skiing: SPORT_TYPE.NORDIC_SKI,
  cross_country_skiing_ws: SPORT_TYPE.NORDIC_SKI,
  skate_skiing_ws: SPORT_TYPE.NORDIC_SKI,
  nordic_ski: SPORT_TYPE.NORDIC_SKI,
  backcountry_skiing: SPORT_TYPE.BACKCOUNTRY_SKI,
  backcountry_ski: SPORT_TYPE.BACKCOUNTRY_SKI,
  roller_skiing: SPORT_TYPE.ROLLER_SKI,
  roller_ski: SPORT_TYPE.ROLLER_SKI,
  resort_skiing: SPORT_TYPE.ALPINE_SKI,
  // Strava writes activity type numbers: 1 is a ride, 9 a run.
  '1': SPORT_TYPE.CYCLING,
  '3': SPORT_TYPE.BACKCOUNTRY_SKI,
  '7': SPORT_TYPE.NORDIC_SKI,
  '8': SPORT_TYPE.ROLLER_SKI,
  '9': SPORT_TYPE.RUNNING,
};

/** The sport a GPX track declares, if it is one we recognize. */
export function gpxSport(type: unknown): SPORT_TYPE | undefined {
  if (typeof type !== 'string' && typeof type !== 'number') return undefined;
  const key = String(type)
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return GPX_SPORTS[key];
}
