import { BadRequestException } from '@nestjs/common';

import { gpxSport, isRouteSport } from '@openathlete/shared';

import { toNumber } from './activity-parser.utils';
import { MAX_MANUAL_GPX_POINTS, parseGpx } from './manual-gpx-import';
import {
  elevationGain,
  trackDistance,
  trackPosition,
} from './manual-track-import';
import { routePointsOf } from './training-route';

/** Longer than any run, ride or ski session, and what a query for one accepts */
const MAX_DISTANCE = 1_000_000;

const text = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

/**
 * The way a GPX file describes: its first track, or its first planned route.
 * Unlike an activity it needs no times, and any it has are left out, as are
 * heart rate and every other reading.
 */
export function prepareRouteGpx(buffer: Buffer) {
  const { name, tracks, routes } = parseGpx(buffer);
  const track = [...tracks, ...routes].find((item) => item.points?.length);
  if (!track) throw new BadRequestException('GPX_INVALID');
  if (track.points!.length > MAX_MANUAL_GPX_POINTS)
    throw new BadRequestException('GPX_LIMIT');

  const latlng = track.points!.map(({ latitude, longitude }) =>
    trackPosition(toNumber(latitude), toNumber(longitude)),
  );
  const altitude = track.points!.map(({ elevation }) => toNumber(elevation));
  // A plan may leave kilometres between two points: with an hour for each, no
  // stretch is taken for a GPS glitch
  const { total } = trackDistance(
    latlng,
    latlng.map((_, index) => index * 3600),
  );
  if (total > MAX_DISTANCE) throw new BadRequestException('GPX_LIMIT');
  // Not a number: the point is kept without an altitude
  const points = routePointsOf({
    latlng,
    altitude: altitude.map((value) => value ?? NaN),
  });
  if (!points) throw new BadRequestException('GPX_INVALID');

  const sport = gpxSport(track.type);
  const known = altitude.filter((value) => value !== null);
  return {
    name: text(track.name) ?? text(name),
    sport: sport && isRouteSport(sport) ? sport : null,
    distance: Math.round(total),
    elevationGain: known.length ? elevationGain(known) : null,
    points,
  };
}
