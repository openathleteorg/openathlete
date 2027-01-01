import { isValidGpsPoint } from '@openathlete/shared';

import { haversine } from '../activity-analysis/tracks';

/** A place on the way whose altitude is known */
export interface ProfilePoint {
  /** Its position in the track, to find it on the map */
  index: number;
  /** Metres from the start */
  distance: number;
  /** Metres */
  altitude: number;
}

/**
 * How high a route is along the way, from its own track. Points without a
 * position or an altitude are left out. Null when fewer than two remain.
 *
 * A simplified track is a little shorter than the run it comes from, so its
 * distances are stretched to the length the route is known by.
 */
export function routeProfile(
  track: number[][],
  altitudes: (number | null)[],
  length: number,
): ProfilePoint[] | null {
  const profile: ProfilePoint[] = [];
  let distance = 0;
  let previous: number[] | null = null;
  track.forEach((point, index) => {
    if (!isValidGpsPoint(point)) return;
    if (previous) distance += haversine(previous, point);
    previous = point;
    const altitude = altitudes[index];
    if (typeof altitude === 'number' && Number.isFinite(altitude))
      profile.push({ index, distance, altitude });
  });
  if (profile.length < 2 || !distance) return null;
  const scale = length > 0 ? length / distance : 1;
  return profile.map((point) => ({
    ...point,
    distance: point.distance * scale,
  }));
}

/** The point of a profile closest to a distance from the start */
export const nearestOnProfile = (profile: ProfilePoint[], metres: number) =>
  profile.reduce((best, point) =>
    Math.abs(point.distance - metres) < Math.abs(best.distance - metres)
      ? point
      : best,
  );

/** Climbs smaller than this, in metres, are altitude noise: as for uploads */
const NOISE = 2;
/** Metres a slope is measured over: between two points it is mostly noise */
const SLOPE_WINDOW = 100;

function gainOf(profile: ProfilePoint[]) {
  let gain = 0;
  let reference = profile[0].altitude;
  for (const { altitude } of profile) {
    if (altitude < reference) reference = altitude;
    else if (altitude - reference >= NOISE) {
      gain += altitude - reference;
      reference = altitude;
    }
  }
  return gain;
}

/** Altitude at positions along the way, asked for in rising order */
function altitudeReader(profile: ProfilePoint[]) {
  let i = 0;
  return (position: number) => {
    while (i < profile.length - 2 && profile[i + 1].distance < position) i++;
    const [from, to] = [profile[i], profile[i + 1]];
    const step = to.distance - from.distance;
    const share = step ? Math.min(1, (position - from.distance) / step) : 0;
    return from.altitude + share * (to.altitude - from.altitude);
  };
}

/** Metres climbed per metre on the steepest 100 m up; 0 when none goes up */
function steepestOf(profile: ProfilePoint[]) {
  const first = profile[0].distance;
  const last = profile[profile.length - 1].distance;
  const window = Math.min(SLOPE_WINDOW, last - first);
  if (!window) return 0;
  // The steepest stretch begins or ends on a point of the profile
  const starts = profile
    .flatMap(({ distance }) => [distance, distance - window])
    .filter((start) => start >= first && start <= last - window)
    .sort((a, b) => a - b);
  const low = altitudeReader(profile);
  const high = altitudeReader(profile);
  return starts.reduce(
    (most, start) =>
      Math.max(most, (high(start + window) - low(start)) / window),
    0,
  );
}

/**
 * How steep each stretch between two points of a profile is, as a share, and
 * negative downhill. A short stretch is measured over the 100 m around it, so
 * none is steeper than the steepest climb.
 */
export function stretchSlopes(profile: ProfilePoint[]) {
  const first = profile[0].distance;
  const last = profile[profile.length - 1].distance;
  const window = Math.min(SLOPE_WINDOW, last - first);
  const low = altitudeReader(profile);
  const high = altitudeReader(profile);
  return profile.slice(1).map(({ distance }, i) => {
    if (!window) return 0;
    const middle = (profile[i].distance + distance) / 2;
    const start = Math.min(Math.max(middle - window / 2, first), last - window);
    return (high(start + window) - low(start)) / window;
  });
}

/**
 * Slopes from which the colour changes: the steps of the rides of OpenAthlete
 * World, and one more for the walls
 */
export const SLOPE_STEPS = [0.03, 0.06, 0.09, 0.12];

/** 0 for flat or downhill, up to 4 for the steepest climbs */
export const slopeLevel = (slope: number) =>
  SLOPE_STEPS.filter((step) => slope >= step).length;

/**
 * How much a route goes up and down, in metres, and its steepest climb as a
 * share. The gain it is known by is kept, so it reads the same everywhere;
 * the loss follows from it with the altitudes of the start and the end.
 */
export function routeClimb(profile: ProfilePoint[], knownGain: number | null) {
  // 0 is what a file without a total leaves, not a flat route
  const gain = knownGain || gainOf(profile);
  const net = profile[profile.length - 1].altitude - profile[0].altitude;
  return {
    gain,
    loss: Math.max(0, gain - net),
    steepest: steepestOf(profile),
  };
}
