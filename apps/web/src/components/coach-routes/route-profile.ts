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
