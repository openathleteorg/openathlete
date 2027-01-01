import { parseGPXWithCustomParser } from '@we-gold/gpxjs';
import { DOMParser } from 'xmldom-qsa';

import { BadRequestException } from '@nestjs/common';

import {
  ActivityImportWarning,
  ActivityStream,
  SPORT_TYPE,
  gpxSport,
} from '@openathlete/shared';

import { toNumber, toTimestamp } from './activity-parser.utils';
import { calculateSegmentMetrics } from './activity-segment';
import { buildFitActivityDetails } from './fit-activity-details';
import {
  MAX_MANUAL_TRACK_POINTS,
  alignChannel,
  alignHeartrate,
  elevationGain,
  maxSpeed,
  trackDistance,
  trackMovingTime,
  trackPosition,
} from './manual-track-import';

/** Same limits as manual FIT files. */
export const MAX_MANUAL_GPX_POINTS = MAX_MANUAL_TRACK_POINTS;

type GpxPoint = {
  latitude?: unknown;
  longitude?: unknown;
  elevation?: unknown;
  time?: unknown;
  extensions?: Record<string, unknown>;
};
type GpxTrack = { name?: unknown; type?: unknown; points?: GpxPoint[] };

/**
 * A sensor value from point extensions, by local name whatever the namespace
 * prefix: Garmin Connect writes ns3:hr, others gpxtpx:hr or plain hr, usually
 * inside a TrackPointExtension element.
 */
export function extensionValue(
  extensions: unknown,
  names: string[],
  depth = 0,
): number | null {
  if (!extensions || typeof extensions !== 'object' || depth > 2) return null;
  const entries = Object.entries(extensions as Record<string, unknown>);
  for (const [key, value] of entries) {
    const local = key.split(':').pop()!.toLowerCase();
    if (names.includes(local)) {
      const number = toNumber(value);
      if (number !== null) return number;
    }
  }
  for (const [, value] of entries) {
    const nested = extensionValue(value, names, depth + 1);
    if (nested !== null) return nested;
  }
  return null;
}

/** The tracks and planned routes of a GPX file */
export function parseGpx(buffer: Buffer) {
  try {
    const [parsed, error] = parseGPXWithCustomParser(
      buffer.toString('utf-8'),
      (text) => new DOMParser().parseFromString(text, 'text/xml'),
    );
    if (error || !parsed) throw error;
    return {
      name: parsed.metadata?.name as unknown,
      tracks: (parsed.tracks ?? []) as GpxTrack[],
      routes: (parsed.routes ?? []) as GpxTrack[],
    };
  } catch {
    throw new BadRequestException('GPX_INVALID');
  }
}

/**
 * Validates a recorded GPX activity and prepares it like a manual FIT file.
 * GPX has no laps, timer or summary: distance, moving time and climbing are
 * computed from the track. `sport` overrides the sport the file declares.
 */
export function prepareManualGpx(buffer: Buffer, sport?: SPORT_TYPE) {
  const { tracks, routes } = parseGpx(buffer);
  // The first track, all its segments. A route alone is a plan, not an activity.
  const track = tracks.find((item) => item.points?.length);
  if (!track) {
    throw new BadRequestException(
      routes.length ? 'GPX_NO_TIME' : 'GPX_INVALID',
    );
  }
  if (track.points!.length > MAX_MANUAL_GPX_POINTS)
    throw new BadRequestException('GPX_LIMIT');

  // Timed points in order; a point going back in time is a recording glitch.
  const points: { at: number; point: GpxPoint }[] = [];
  for (const point of track.points!) {
    const at = toTimestamp(point.time);
    if (at === null) continue;
    if (points.length && at < points[points.length - 1].at) continue;
    points.push({ at, point });
  }
  if (points.length < 2 || points[points.length - 1].at === points[0].at)
    throw new BadRequestException('GPX_NO_TIME');
  const startDate = new Date(points[0].at);
  const elapsed = (points[points.length - 1].at - points[0].at) / 1000;
  if (
    elapsed > 7 * 86400 ||
    startDate.getTime() + elapsed * 1000 > Date.now() + 5 * 60000
  )
    throw new BadRequestException('GPX_INVALID');

  const time = points.map(({ at }) => (at - points[0].at) / 1000);
  const coordinates = points.map(({ point }) =>
    trackPosition(toNumber(point.latitude), toNumber(point.longitude)),
  );
  const { distance, total } = trackDistance(coordinates, time);
  const hasGps = coordinates.some((point) => point.length === 2);
  const readings = (names: string[]) =>
    points.map(({ point }) => {
      const value = extensionValue(point.extensions, names);
      return value !== null && Number.isFinite(value) && value >= 0
        ? value
        : null;
    });
  const sensor = (names: string[]) => alignChannel(readings(names));
  const channels = {
    altitude: alignChannel(
      points.map(({ point }) => toNumber(point.elevation)),
    ),
    heartrate: alignHeartrate(readings(['hr', 'heartrate']), time),
    cadence: sensor(['cad', 'cadence']),
    watts: sensor(['power', 'watts']),
  };

  const stream: ActivityStream = { time };
  if (hasGps) {
    stream.latlng = coordinates;
    stream.distance = distance;
  }
  for (const [key, channel] of Object.entries(channels))
    if (channel.values) stream[key as keyof typeof channels] = channel.values;

  // Moving time: stretches faster than a slow walk; all of it without GPS.
  const movingTime = trackMovingTime(
    time,
    hasGps ? distance : undefined,
    elapsed,
  );
  const metrics = calculateSegmentMetrics(stream, 0, elapsed + 1);
  let details: ReturnType<typeof buildFitActivityDetails>;
  try {
    details = buildFitActivityDetails({ stream });
  } catch {
    throw new BadRequestException('GPX_INVALID');
  }
  const detected = gpxSport(track.type);
  const chosen = sport ?? detected ?? SPORT_TYPE.OTHER;
  const incomplete =
    details.incomplete ||
    Object.values(channels).some((channel) => channel.incomplete);
  return {
    startDate,
    endDate: new Date(startDate.getTime() + elapsed * 1000),
    details,
    warnings: [
      ...(incomplete ? ['GPX_INCOMPLETE_CHANNELS' as const] : []),
      ...(hasGps ? [] : ['GPX_NO_GPS' as const]),
      ...(chosen === SPORT_TYPE.OTHER ? ['GPX_UNKNOWN_SPORT' as const] : []),
    ] satisfies ActivityImportWarning[],
    activity: {
      sport: chosen,
      distance: hasGps ? Math.round(total) : 0,
      movingTime,
      elevationGain: channels.altitude.values
        ? elevationGain(channels.altitude.values)
        : 0,
      averageSpeed: hasGps ? total / movingTime : 0,
      maxSpeed: hasGps ? maxSpeed(time, distance) : 0,
      averageHeartrate: metrics.average_heartrate ?? null,
      maxHeartrate: metrics.max_heartrate ?? null,
      averageCadence: metrics.average_cadence ?? null,
      averageWatts: metrics.average_watts ?? null,
      maxWatts: metrics.max_watts ?? null,
      weightedAverageWatts: null,
      kilojoules: metrics.kilojoules ?? null,
    },
  };
}
