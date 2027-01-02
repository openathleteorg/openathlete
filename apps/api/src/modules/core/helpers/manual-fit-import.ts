import { BadRequestException } from '@nestjs/common';

import {
  ActivityImportWarning,
  MAX_ACTIVITY_FILE_BYTES,
  SPORT_TYPE,
} from '@openathlete/shared';

import { ActivityParseResult } from './activity-parser.interface';
import { calculateSegmentMetrics } from './activity-segment';
import { buildFitActivityDetails } from './fit-activity-details';
import { fitRecordingFields } from './fit-recording-fields';
import { extractGarminFitNutrition, extractGarminFitRpe } from './garmin';

export const MAX_MANUAL_FIT_BYTES = MAX_ACTIVITY_FILE_BYTES;
export const MAX_MANUAL_FIT_RECORDS = 100_000;

/** Channels whose samples may be null where the sensor recorded none */
const NULLABLE_SENSOR_CHANNELS = new Set([
  'speed',
  'altitude',
  'heartrate',
  'cadence',
  'watts',
  'verticalOscillation',
  'stepLength',
  'verticalRatio',
  'respiration',
  'stanceTime',
  'leftRightBalance',
  'dfaAlpha1',
]);

export function fitSport(sport: unknown, subSport: unknown): SPORT_TYPE {
  if (sport === 1)
    return subSport === 3 ? SPORT_TYPE.TRAIL_RUNNING : SPORT_TYPE.RUNNING;
  if (sport === 2) {
    if (subSport === 8) return SPORT_TYPE.MOUNTAIN_BIKE_RIDE;
    if (subSport === 46) return SPORT_TYPE.GRAVEL_RIDE;
    if (subSport === 58) return SPORT_TYPE.VIRTUAL_RIDE;
    return SPORT_TYPE.CYCLING;
  }
  // Garmin mobility: sport 86, not yet named by the bundled FIT SDK.
  if (sport === 86 || sport === 'mobility') return SPORT_TYPE.MOBILITY;
  // Garmin mixed martial arts: sport 80 (mixedMartialArts in the FIT SDK).
  if (sport === 80 || sport === 'mixedMartialArts')
    return SPORT_TYPE.MARTIAL_ARTS;
  if (sport === 10 || sport === 4) {
    if (subSport === 20) return SPORT_TYPE.WEIGHT_TRAINING;
    if (subSport === 43) return SPORT_TYPE.YOGA;
    if (subSport === 44) return SPORT_TYPE.PILATES;
    if (subSport === 15) return SPORT_TYPE.ELLIPTICAL;
    if (subSport === 14) return SPORT_TYPE.ROWING;
    // Indoor skiing: what Concept2 writes for a SkiErg.
    if (subSport === 25) return SPORT_TYPE.NORDIC_SKI;
    if (subSport === 70) return SPORT_TYPE.HIGH_INTENSITY_INTERVAL_TRAINING;
    return SPORT_TYPE.WORKOUT;
  }
  const sports: Record<number, SPORT_TYPE> = {
    5: SPORT_TYPE.SWIMMING,
    7: SPORT_TYPE.SOCCER,
    8: SPORT_TYPE.TENNIS,
    11: SPORT_TYPE.WALK,
    12: SPORT_TYPE.NORDIC_SKI,
    13: SPORT_TYPE.ALPINE_SKI,
    14: SPORT_TYPE.SNOWBOARD,
    15: SPORT_TYPE.ROWING,
    17: SPORT_TYPE.HIKING,
    21: SPORT_TYPE.E_BIKE_RIDE,
    25: SPORT_TYPE.GOLF,
    31: SPORT_TYPE.ROCK_CLIMBING,
    32: SPORT_TYPE.SAIL,
    35: SPORT_TYPE.SNOWSHOE,
    37: SPORT_TYPE.STAND_UP_PADDLING,
    38: SPORT_TYPE.SURFING,
    41: SPORT_TYPE.KAYAKING,
  };
  return typeof sport === 'number'
    ? (sports[sport] ?? SPORT_TYPE.OTHER)
    : SPORT_TYPE.OTHER;
}

const positive = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined;

const positiveOrZero = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;

/** FIT `sport` values that are not a sport of their own */
const FIT_TRANSITION = 3;
const FIT_MULTISPORT = 18;
// The previous FIT import check allowed one second of timer overrun.
// The original recording device was not identified.
const FIT_TIMER_OVERRUN_TOLERANCE_SECONDS = 1;

/**
 * A multisport recording (triathlon, duathlon, brick) as one parse result
 * per sport, as Garmin Connect splits it: transitions are left out, and
 * each part's samples, distance and laps start from its own beginning. A
 * file with one session, or none, comes back as it is.
 */
export function splitFitSessions(
  parsed: ActivityParseResult,
): ActivityParseResult[] {
  const sessions = parsed.fit?.sessions ?? [];
  if (sessions.length <= 1) return [parsed];
  const startOf = (session: Record<string, unknown>) =>
    session.startTime instanceof Date ? session.startTime.getTime() : NaN;
  const origin = startOf(sessions[0]);
  const time = parsed.stream.time ?? [];
  return sessions
    .map((session, index) => ({ session, nextSession: sessions[index + 1] }))
    .filter(
      ({ session }) =>
        session.sport !== FIT_TRANSITION && session.sport !== FIT_MULTISPORT,
    )
    .map(({ session, nextSession }) => {
      const from = (startOf(session) - origin) / 1000;
      const elapsed = positive(session.totalElapsedTime);
      // A missing summary can leave the samples as the only duration source.
      // Keep those samples within this discipline, including before transitions.
      const to =
        elapsed !== undefined
          ? from + elapsed
          : nextSession
            ? (startOf(nextSession) - origin) / 1000
            : Infinity;
      const first = time.findIndex((t) => t >= from);
      const end = time.findIndex((t) => t >= to);
      const [a, b] = [
        first === -1 ? time.length : first,
        end === -1 ? time.length : end,
      ];
      const stream: ActivityParseResult['stream'] = {};
      for (const [key, values] of Object.entries(parsed.stream)) {
        if (!Array.isArray(values) || values.length !== time.length) continue;
        const part = values.slice(a, b);
        // A sensor worn for another discipline only: not a channel of this one
        if (part.length && part.every((value) => value === null)) continue;
        (stream as Record<string, unknown[]>)[key] = part;
      }
      stream.time = time.slice(a, b).map((t) => t - from);
      // Cumulative over the whole file: each part starts from zero
      if (stream.distance?.length) {
        const zero = stream.distance[0];
        stream.distance = stream.distance.map((d) => d - zero);
      }
      const segments = (parsed.segments ?? [])
        .filter((s) => s.startTimeSeconds >= from && s.startTimeSeconds < to)
        .map((s, orderIndex) => ({
          ...s,
          orderIndex,
          startTimeSeconds: s.startTimeSeconds - from,
          endTimeSeconds: Math.min(s.endTimeSeconds, to) - from,
        }));
      return {
        stream,
        segments,
        fit: { ...parsed.fit!, sessions: [session] },
      };
    });
}

export function prepareManualFit(parsed: ActivityParseResult) {
  const metadata = parsed.fit;
  if (!metadata || metadata.decodeErrors)
    throw new BadRequestException('FIT_INVALID');
  // A weighing that scales export as "activity" has no session at all
  if (metadata.fileType !== 4 || metadata.sessions.length === 0)
    throw new BadRequestException('FIT_NOT_ACTIVITY');
  if (metadata.sessions.length !== 1 || metadata.sessions[0].sport === 18)
    throw new BadRequestException('FIT_MULTISPORT_UNSUPPORTED');
  const session = metadata.sessions[0];
  const startDate =
    session.startTime instanceof Date ? session.startTime : null;
  const time = parsed.stream.time ?? [];
  const timerSeconds = positive(session.totalTimerTime);
  const elapsedSeconds = positive(session.totalElapsedTime);
  const timerOverrunsElapsed =
    timerSeconds !== undefined &&
    elapsedSeconds !== undefined &&
    timerSeconds - elapsedSeconds > FIT_TIMER_OVERRUN_TOLERANCE_SECONDS;

  // A hand-entered Garmin Connect swim can have a timer but no elapsed time.
  let elapsed = Math.max(elapsedSeconds ?? 0, timerSeconds ?? 0);
  let timer = timerSeconds ?? elapsed;
  const useSampleDuration =
    timerOverrunsElapsed ||
    (elapsedSeconds === undefined &&
      timerSeconds !== undefined &&
      time.length > 0);
  if (useSampleDuration) {
    if (
      time.length < 2 ||
      time.some(
        (value, index) =>
          !Number.isFinite(value) ||
          value < 0 ||
          (index > 0 && value < time[index - 1]),
      )
    ) {
      throw new BadRequestException('FIT_INVALID');
    }
    const sampleSpan = time[time.length - 1] - time[0];
    if (sampleSpan <= 0) throw new BadRequestException('FIT_INVALID');

    elapsed = Math.max(elapsedSeconds ?? 0, sampleSpan);
    const pauses = parsed.stream.timerPaused;
    // The parser marks forward intervals that overlap a timer-off period.
    let sampledActiveTime = timer;
    if (pauses?.length === time.length) {
      sampledActiveTime = 0;
      for (let i = 0; i < time.length - 1; i++) {
        if (!pauses[i]) sampledActiveTime += time[i + 1] - time[i];
      }
    }
    timer = Math.min(elapsed, sampledActiveTime);
  }
  // An empty recording, no time and no sample: nothing happened
  if (!elapsed && !parsed.stream.time?.length)
    throw new BadRequestException('FIT_NOT_ACTIVITY');
  if (
    !startDate ||
    !Number.isFinite(startDate.getTime()) ||
    !elapsed ||
    !timer ||
    elapsed > 7 * 86400 ||
    startDate.getTime() + elapsed * 1000 > Date.now() + 5 * 60000
  )
    throw new BadRequestException('FIT_INVALID');
  if (
    (parsed.stream.time?.length ?? 0) > MAX_MANUAL_FIT_RECORDS ||
    (parsed.segments?.length ?? 0) > 1000
  )
    throw new BadRequestException('FIT_LIMIT');
  // Reject malformed samples, and omit incomplete channels rather than aligning them incorrectly.
  for (const [key, values] of Object.entries(parsed.stream)) {
    if (key === 'latlng') {
      if (
        values?.some(
          (v: unknown) =>
            !Array.isArray(v) ||
            (v.length !== 0 &&
              (v.length !== 2 ||
                !v.every(Number.isFinite) ||
                Math.abs(v[0]) > 90 ||
                Math.abs(v[1]) > 180)),
        )
      )
        delete parsed.stream.latlng;
    } else if (
      values?.some(
        (v: unknown) =>
          !(NULLABLE_SENSOR_CHANNELS.has(key) && v === null) &&
          (typeof v !== 'number' || !Number.isFinite(v)),
      )
    ) {
      throw new BadRequestException('FIT_INVALID');
    }
  }
  const details = buildFitActivityDetails(parsed);
  const metrics = calculateSegmentMetrics(parsed.stream, 0, elapsed + 1);
  const distance =
    positiveOrZero(session.totalDistance) ??
    positiveOrZero(metrics.distance) ??
    0;
  const roundedTimer = Math.round(timer);
  // Keep the integer moving time within the elapsed time we just resolved.
  const movingTime = useSampleDuration
    ? Math.min(roundedTimer, Math.floor(elapsed))
    : roundedTimer;
  const sport = fitSport(session.sport, session.subSport);
  const missingSummary =
    (positiveOrZero(session.totalDistance) === undefined &&
      metrics.distance === undefined) ||
    (positiveOrZero(session.totalAscent) === undefined &&
      metrics.elevation_gain === undefined);
  const nutrition = extractGarminFitNutrition(
    metadata.sessions,
    metadata.manufacturer,
  );
  return {
    startDate,
    endDate: new Date(startDate.getTime() + elapsed * 1000),
    details,
    warnings: [
      ...(details.incomplete ? ['FIT_INCOMPLETE_CHANNELS' as const] : []),
      ...(!parsed.stream.time?.length ? ['FIT_NO_STREAM' as const] : []),
      ...(missingSummary ? ['FIT_MISSING_SUMMARY' as const] : []),
      ...(sport === SPORT_TYPE.OTHER ? ['FIT_UNKNOWN_SPORT' as const] : []),
    ] satisfies ActivityImportWarning[],
    activity: {
      ...fitRecordingFields(parsed),
      sport,
      distance,
      movingTime,
      elevationGain:
        positiveOrZero(session.totalAscent) ??
        positiveOrZero(metrics.elevation_gain) ??
        0,
      averageSpeed:
        positiveOrZero(session.enhancedAvgSpeed) ??
        positiveOrZero(session.avgSpeed) ??
        distance / timer,
      maxSpeed:
        positiveOrZero(session.enhancedMaxSpeed) ??
        positiveOrZero(session.maxSpeed) ??
        positiveOrZero(metrics.max_speed) ??
        0,
      averageHeartrate:
        positiveOrZero(session.avgHeartRate) ??
        metrics.average_heartrate ??
        null,
      maxHeartrate:
        positiveOrZero(session.maxHeartRate) ?? metrics.max_heartrate ?? null,
      averageCadence:
        positiveOrZero(session.avgCadence) ?? metrics.average_cadence ?? null,
      averageWatts:
        positiveOrZero(session.avgPower) ?? metrics.average_watts ?? null,
      maxWatts: positiveOrZero(session.maxPower) ?? metrics.max_watts ?? null,
      weightedAverageWatts: positiveOrZero(session.normalizedPower) ?? null,
      kilojoules:
        positiveOrZero(session.totalWork) !== undefined
          ? Number(session.totalWork) / 1000
          : null,
      rpe: extractGarminFitRpe(metadata.sessions) ?? null,
      caloriesConsumed: nutrition?.caloriesConsumed ?? null,
      sweatLostMl: nutrition?.sweatLostMl ?? null,
      fluidsIngestedMl: nutrition?.fluidsIngestedMl ?? null,
    },
  };
}
