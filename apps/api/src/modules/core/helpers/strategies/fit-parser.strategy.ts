import { Decoder, Stream } from '@garmin/fitsdk';

import { BadRequestException, Logger } from '@nestjs/common';

import { ActivityStream, isValidGpsPoint } from '@openathlete/shared';

import {
  ActivityParseResult,
  ActivityParser,
  FitFileSegment,
} from '../activity-parser.interface';
import {
  calculateDistance,
  toFitTimestamp,
  toNumber,
} from '../activity-parser.utils';
import type { LapTotals } from '../activity-segment';
import { buildDfaAlpha1Channel } from '../dfa-alpha1';
import { fitRecordingMetadata } from '../fit-recording-metadata';

const logger = new Logger('FitParserStrategy');

type RawLapMessage = Record<string, unknown>;
type BaseLapSegment = {
  startMs: number | null;
  endMs: number | null;
  durationSeconds: number | null;
  totals: LapTotals;
  name?: string;
  order: number;
};

// FIT event/type IDs when enum conversion is disabled.
const TIMER_EVENT = 0;
const TIMER_START = 0;
const TIMER_STOP_TYPES = new Set([1, 4, 8, 9]);

// FIT left_right_balance: the top bit says the share is the right leg's, the
// seven below hold it in %.
const BALANCE_RIGHT = 0x80;
const BALANCE_SHARE = 0x7f;

/**
 * The right leg's share of the power in %. Null without the right flag: the
 * profile then leaves the side unknown, and a guess could swap the legs.
 */
function rightShare(value: unknown): number | null {
  if (typeof value !== 'number' || !(value & BALANCE_RIGHT)) return null;
  const share = value & BALANCE_SHARE;
  return share <= 100 ? share : null;
}

function fitTimerPauses(
  time: number[],
  events: Record<string, unknown>[],
  startTimestamp: number,
): number[] {
  const transitions = events
    .flatMap(({ event, eventType, timestamp }) => {
      if (event !== TIMER_EVENT || typeof eventType !== 'number') return [];
      const paused = TIMER_STOP_TYPES.has(eventType);
      if (!paused && eventType !== TIMER_START) return [];
      const ms = toFitTimestamp(timestamp);
      return ms !== null && Number.isFinite(ms)
        ? [{ time: (ms - startTimestamp) / 1000, paused }]
        : [];
    })
    .sort((a, b) => a.time - b.time);

  let paused = false;
  let next = 0;
  return time.map((t, i) => {
    while (transitions[next]?.time <= t) paused = transitions[next++].paused;
    let overlapsPause = paused;
    // The chart and time-weighted analysis both use forward intervals.
    while (transitions[next]?.time < time[i + 1]) {
      paused = transitions[next++].paused;
      overlapsPause ||= paused;
    }
    return overlapsPause ? 1 : 0;
  });
}

/**
 * Longest stretch without a sensor sample that is bridged by default. Watches
 * and apps (Gadgetbridge, smart bands) often write heart rate or altitude in
 * fewer records than the timeline: those short gaps are interpolated so the
 * channel stays aligned with time. A longer one is a real dropout:
 * fillSensorGaps then leaves the channel incomplete and it is omitted, while
 * bridgeShortGaps keeps it with nulls.
 */
const MAX_SENSOR_GAP_SECONDS = 60;

/**
 * Power and cadence change within seconds: a longer gap is left open rather
 * than drawn as an effort nobody measured.
 */
const MAX_POWER_GAP_SECONDS = 15;

/**
 * Running dynamics stop as soon as the athlete walks: a longer gap stays open,
 * so a walking break remains visible.
 */
const MAX_RUNNING_DYNAMICS_GAP_SECONDS = 15;

/**
 * Bridges a short gap as fillSensorGaps does, but leaves a longer one as a
 * null at its own index: the series keeps the length of time, so the channel
 * survives, the chart draws nothing there — as Garmin Connect does while
 * walking — and a metric skips the null.
 */
function bridgeShortGaps(
  values: (number | null)[],
  time: number[],
  maxGapSeconds = MAX_SENSOR_GAP_SECONDS,
): (number | null)[] | null {
  if (values.length !== time.length) return null;
  if (!values.some((value) => value !== null)) return null;
  const filled = [...values];
  const known = values.flatMap((value, index) =>
    value === null ? [] : [index],
  );
  const first = known[0];
  const last = known[known.length - 1];
  for (let i = 0; i < first; i++) {
    if (time[first] - time[i] <= maxGapSeconds) filled[i] = values[first];
  }
  for (let i = last + 1; i < values.length; i++) {
    if (time[i] - time[last] <= maxGapSeconds) filled[i] = values[last];
  }
  for (let k = 1; k < known.length; k++) {
    const a = known[k - 1];
    const b = known[k];
    if (b - a < 2) continue;
    const span = time[b] - time[a];
    // A walking pause stays a gap, not an invented contact time
    if (span > maxGapSeconds) continue;
    for (let i = a + 1; i < b; i++) {
      const share = span > 0 ? (time[i] - time[a]) / span : 0;
      filled[i] = values[a]! + (values[b]! - values[a]!) * share;
    }
  }
  return filled;
}

function fillSensorGaps(
  values: (number | null)[],
  time: number[],
): number[] | null {
  const present = (series: (number | null)[]) =>
    series.filter((value): value is number => value !== null);
  const known = values.flatMap((value, index) =>
    value === null ? [] : [index],
  );
  if (!known.length) return null;
  if (values.length !== time.length) return present(values);
  const filled = [...values];
  const bridgeable = (from: number, to: number) =>
    time[to] - time[from] <= MAX_SENSOR_GAP_SECONDS;

  const first = known[0];
  const last = known[known.length - 1];
  for (let i = 0; i < first; i++) {
    if (bridgeable(i, first)) filled[i] = values[first];
  }
  for (let i = last + 1; i < values.length; i++) {
    if (bridgeable(last, i)) filled[i] = values[last];
  }
  for (let k = 1; k < known.length; k++) {
    const a = known[k - 1];
    const b = known[k];
    if (b - a < 2) continue;
    if (!bridgeable(a, b)) {
      // The first record after a pause can miss a sensor: it takes its
      // nearest neighbour's value
      for (let i = a + 1; i < b; i++) {
        if (bridgeable(i, b)) filled[i] = values[b];
        else if (bridgeable(a, i)) filled[i] = values[a];
      }
      continue;
    }
    const span = time[b] - time[a];
    for (let i = a + 1; i < b; i++) {
      const share = span > 0 ? (time[i] - time[a]) / span : 0;
      filled[i] = values[a]! + (values[b]! - values[a]!) * share;
    }
  }
  // A gap still open leaves a shorter series, omitted later rather than
  // misaligned with time
  return present(filled);
}

const RECORD_MESSAGE = 20;
/** Messages of any kind: far more than a recording of several days holds */
const MAX_FIT_MESSAGES = 1_000_000;

export class FitParserStrategy implements ActivityParser {
  /** Decoding blocks the process: it stops, with FIT_LIMIT, past `maxRecords` */
  constructor(private readonly maxRecords = MAX_FIT_MESSAGES) {}

  private readonly supportedMimeTypes = [
    'application/vnd.garmin.fit',
    'application/fit',
    'application/octet-stream',
  ];

  canHandle(mimetype: string): boolean {
    const normalizedMimeType = mimetype.toLowerCase().trim();
    return this.supportedMimeTypes.some((type) =>
      normalizedMimeType.includes(type),
    );
  }

  async parse(fileBuffer: ArrayBuffer): Promise<ActivityParseResult> {
    const buffer = Buffer.from(fileBuffer);
    const stream = Stream.fromBuffer(buffer);
    const decoder = new Decoder(stream);

    if (!decoder.isFIT()) {
      return { stream: {}, segments: [] };
    }

    if (!decoder.checkIntegrity()) {
      return { stream: {}, segments: [] };
    }

    // FIT `hrv` messages carry no timestamp of their own, but they are interleaved
    // with (timestamped) `record` messages in the stream. mesgListener exposes that
    // ordered stream, so we anchor each hrv message to the last record timestamp —
    // rebuilding a drift-free real-time axis and letting computeDfaAlpha1 cut out
    // recording gaps (a pure cumulative-RR clock silently lags after a dropout).
    let lastRecordMs: number | null = null;
    const anchoredHrv: Array<{
      time?: Array<number | null> | null;
      anchorMs?: number | null;
    }> = [];

    let messageCount = 0;
    let recordCount = 0;
    let overLimit = false;
    const { messages, errors } = decoder.read({
      applyScaleAndOffset: true,
      expandSubFields: true,
      expandComponents: true,
      convertTypesToStrings: false,
      convertDateTimesToDates: true,
      // Keep Garmin-proprietary session fields (nutrition 177/178/179, ...)
      // in the primary decode so a single pass feeds extractGarminFitNutrition
      // from fit.sessions (no second pass, no sessionsExtended).
      includeUnknownData: true,
      mergeHeartRates: true,
      decodeMemoGlobs: false,
      mesgListener: (mesgNum, mesg) => {
        if (mesgNum === RECORD_MESSAGE) recordCount++;
        overLimit =
          ++messageCount > MAX_FIT_MESSAGES || recordCount > this.maxRecords;
        // The decoder stops reading there and lists it among its errors
        if (overLimit) throw new Error('FIT_LIMIT');
        if (mesgNum === RECORD_MESSAGE) {
          // record — track the latest timestamp to anchor hrv messages.
          // Reuse the shared FIT timestamp converter (Date → ms, or FIT seconds
          // → ms) instead of re-implementing the conversion inline.
          const ms = toFitTimestamp(
            (mesg as unknown as { timestamp?: unknown }).timestamp,
          );
          if (ms !== null) lastRecordMs = ms;
        } else if (mesgNum === 78) {
          // hrv — anchor to the last record timestamp (hrv has none of its own).
          const time = (
            mesg as unknown as { time?: Array<number | null> | null }
          ).time;
          if (time && time.length > 0) {
            anchoredHrv.push({ time, anchorMs: lastRecordMs });
          }
        }
      },
    });

    if (overLimit) throw new BadRequestException('FIT_LIMIT');

    if (errors && errors.length > 0) {
      logger.warn(`FIT file decode errors detected: ${errors.length} error(s)`);
    }

    if (!messages) {
      return { stream: {}, segments: [] };
    }

    const fit = {
      fileType: (
        messages.fileIdMesgs as Array<Record<string, unknown>> | undefined
      )?.[0]?.type,
      manufacturer: (
        messages.fileIdMesgs as Array<Record<string, unknown>> | undefined
      )?.[0]?.manufacturer as number | undefined,
      sessions: messages.sessionMesgs ?? [],
      decodeErrors: !!errors?.length,
      ...fitRecordingMetadata(
        (messages.fileIdMesgs ?? []) as Array<Record<string, unknown>>,
        (messages.deviceInfoMesgs ?? []) as Array<Record<string, unknown>>,
        Array.isArray(messages.barometerDataMesgs) &&
          messages.barometerDataMesgs.length > 0,
      ),
    };
    const records = (messages.recordMesgs ?? []) as Array<
      Record<string, unknown>
    >;
    if (!records.length) {
      return { stream: {}, segments: [], fit };
    }

    const session = (messages.sessionMesgs?.[0] ?? null) as Record<
      string,
      unknown
    > | null;

    const startTimeValue = session?.startTime ?? session?.start_time ?? null;
    const startTimestamp =
      startTimeValue instanceof Date
        ? startTimeValue.getTime()
        : typeof startTimeValue === 'number'
          ? startTimeValue * 1000
          : startTimeValue
            ? new Date(startTimeValue as string).getTime()
            : null;

    const result: ActivityStream = {};
    const time: number[] = [];
    const latlng: number[][] = [];
    const altitude: (number | null)[] = [];
    const heartrate: (number | null)[] = [];
    const cadence: (number | null)[] = [];
    const watts: (number | null)[] = [];
    const distance: number[] = [];
    const speed: (number | null)[] = [];
    const temp: number[] = [];
    const verticalOscillation: (number | null)[] = [];
    const stepLength: (number | null)[] = [];
    const verticalRatio: (number | null)[] = [];
    const respiration: (number | null)[] = [];
    const stanceTime: (number | null)[] = [];
    const leftRightBalance: (number | null)[] = [];
    // Absolute timestamps (ms) of the records kept in the stream, for the
    // native DFA alpha-1 channel (aligned 1:1 with `time` below).
    const includedTimestamps: Array<number | null> = [];

    let previousLat: number | null = null;
    let previousLon: number | null = null;
    let cumulativeDistance = 0;
    let hasDistance = false;

    let latestTimestamp = -Infinity;
    for (const record of records) {
      const timestamp =
        record.timestamp instanceof Date
          ? record.timestamp.getTime()
          : typeof record.timestamp === 'number'
            ? record.timestamp * 1000
            : null;
      // Some watches write a few records again after a lap, a second or
      // thirty back: the copy is dropped so that time never goes backwards
      if (timestamp !== null && timestamp < latestTimestamp) continue;
      if (timestamp !== null) latestTimestamp = timestamp;
      includedTimestamps.push(timestamp);

      const lat =
        typeof record.positionLat === 'number' ? record.positionLat : null;
      const lon =
        typeof record.positionLong === 'number' ? record.positionLong : null;

      // Check for altitude with different possible field names
      const alt =
        typeof record.altitude === 'number'
          ? record.altitude
          : typeof record.enhancedAltitude === 'number'
            ? record.enhancedAltitude
            : null;

      const hr =
        typeof record.heartRate === 'number'
          ? record.heartRate
          : typeof record.heart_rate === 'number'
            ? record.heart_rate
            : null;
      const cad =
        typeof record.cadence === 'number'
          ? record.cadence
          : typeof record.cadenceRpm === 'number'
            ? record.cadenceRpm
            : null;
      const power = typeof record.power === 'number' ? record.power : null;
      const dist = typeof record.distance === 'number' ? record.distance : null;
      const enhancedSpeed = toNumber(record.enhancedSpeed);
      const legacySpeed = toNumber(record.speed);
      speed.push(
        enhancedSpeed !== null && enhancedSpeed >= 0
          ? enhancedSpeed
          : legacySpeed !== null && legacySpeed >= 0
            ? legacySpeed
            : null,
      );

      if (startTimestamp !== null && timestamp !== null) {
        time.push(Math.max(0, (timestamp - startTimestamp) / 1000));
      } else if (time.length) {
        time.push(time[time.length - 1]);
      } else {
        time.push(0);
      }

      const point =
        lat !== null && lon !== null
          ? [lat * (180 / 2 ** 31), lon * (180 / 2 ** 31)]
          : [];
      if (isValidGpsPoint(point)) {
        const [latDeg, lonDeg] = point;

        if (previousLat !== null && previousLon !== null) {
          cumulativeDistance += calculateDistance(
            previousLat,
            previousLon,
            latDeg,
            lonDeg,
          );
        }

        latlng.push([latDeg, lonDeg]);
        previousLat = latDeg;
        previousLon = lonDeg;
      } else {
        // Keep the sample so positions stay aligned with time; the gap is
        // not bridged when computing distance either.
        latlng.push([]);
        previousLat = null;
        previousLon = null;
      }

      if (dist !== null) {
        // Anchor leading gaps to the first distance, avoiding a false jump.
        if (!hasDistance) distance.fill(dist);
        hasDistance = true;
        cumulativeDistance = dist;
      }
      distance.push(hasDistance ? cumulativeDistance : 0);

      altitude.push(alt);

      heartrate.push(hr);

      cadence.push(cad);

      watts.push(power);

      // A zero is a missing sample: 0 ms contact time cannot happen, and
      // Garmin leaves the field out instead of writing one
      stanceTime.push(
        typeof record.stanceTime === 'number' && record.stanceTime > 0
          ? record.stanceTime
          : null,
      );

      leftRightBalance.push(rightShare(record.leftRightBalance));

      const num = (v: unknown) =>
        typeof v === 'number' && Number.isFinite(v) ? v : null;

      verticalOscillation.push(num(record.verticalOscillation));
      stepLength.push(num(record.stepLength));
      verticalRatio.push(num(record.verticalRatio));
      respiration.push(num(record.enhancedRespirationRate));

      if (
        typeof record.temperature === 'number' &&
        Number.isFinite(record.temperature)
      ) {
        temp.push(record.temperature);
      }
    }

    if (time.length) {
      result.time = time;
    }
    if (latlng.some(isValidGpsPoint)) {
      result.latlng = latlng;
    }
    const altitudeSeries = fillSensorGaps(altitude, time);
    if (altitudeSeries) {
      result.altitude = altitudeSeries;
    }
    const heartrateSeries = fillSensorGaps(heartrate, time);
    if (heartrateSeries) {
      result.heartrate = heartrateSeries;
    }
    const cadenceSeries = bridgeShortGaps(cadence, time, MAX_POWER_GAP_SECONDS);
    if (cadenceSeries) {
      result.cadence = cadenceSeries;
    }
    const wattsSeries = bridgeShortGaps(watts, time, MAX_POWER_GAP_SECONDS);
    if (wattsSeries) {
      result.watts = wattsSeries;
    }
    const verticalOscillationSeries = bridgeShortGaps(
      verticalOscillation,
      time,
      MAX_RUNNING_DYNAMICS_GAP_SECONDS,
    );
    if (verticalOscillationSeries) {
      result.verticalOscillation = verticalOscillationSeries;
    }

    const stepLengthSeries = bridgeShortGaps(
      stepLength,
      time,
      MAX_RUNNING_DYNAMICS_GAP_SECONDS,
    );
    if (stepLengthSeries) {
      result.stepLength = stepLengthSeries;
    }

    const verticalRatioSeries = bridgeShortGaps(
      verticalRatio,
      time,
      MAX_RUNNING_DYNAMICS_GAP_SECONDS,
    );
    if (verticalRatioSeries) {
      result.verticalRatio = verticalRatioSeries;
    }

    const respirationSeries = bridgeShortGaps(respiration, time);
    if (respirationSeries) {
      result.respiration = respirationSeries;
    }

    const stanceTimeSeries = bridgeShortGaps(
      stanceTime,
      time,
      MAX_RUNNING_DYNAMICS_GAP_SECONDS,
    );
    if (stanceTimeSeries) {
      result.stanceTime = stanceTimeSeries;
    }

    // Never bridged: most gaps are coasting, where there is no balance to
    // estimate
    if (leftRightBalance.some((value) => value !== null)) {
      result.leftRightBalance = leftRightBalance;
    }

    if (hasDistance) {
      result.distance = distance;
    }
    if (speed.some((value) => value !== null)) {
      result.speed = speed;
    }
    if (startTimestamp !== null && messages.eventMesgs?.length) {
      const pauses = fitTimerPauses(time, messages.eventMesgs, startTimestamp);
      if (pauses.includes(1)) result.timerPaused = pauses;
    }
    // Only a complete series: a shorter one could not be aligned with time.
    if (temp.length && temp.length === time.length) {
      result.temp = temp;
    }

    // Native DFA alpha-1 (aerobic stability) from the Garmin HRV RR intervals
    // already present in `messages.hrvMesgs`. Computed once at import (≈0.5 s);
    // aligned 1:1 with the included records (`time`). Nulls mark records where
    // alpha-1 could not be computed; the channel is omitted entirely when the
    // file carries no HRV data (e.g. a MyWhoosh-only export).
    const resolvedTimestamps: number[] = (() => {
      let last = startTimestamp ?? 0;
      return includedTimestamps.map((t) => {
        if (t !== null) {
          last = t;
          return t;
        }
        return last;
      });
    })();
    const dfaAlpha1 = buildDfaAlpha1Channel(
      (anchoredHrv.length > 0
        ? anchoredHrv
        : (messages.hrvMesgs ?? undefined)) as Parameters<
        typeof buildDfaAlpha1Channel
      >[0],
      resolvedTimestamps,
    );
    if (dfaAlpha1 && dfaAlpha1.length === time.length) {
      result.dfaAlpha1 = dfaAlpha1;
    }

    const totalDurationSeconds =
      typeof session?.totalTimerTime === 'number'
        ? session.totalTimerTime
        : typeof session?.totalElapsedTime === 'number'
          ? session.totalElapsedTime
          : time.length > 0
            ? time[time.length - 1]
            : null;

    const lapMessages = (messages.lapMesgs ?? []) as Array<
      Record<string, unknown>
    >;
    const segments = this.buildFitSegments(
      lapMessages,
      startTimestamp,
      totalDurationSeconds,
    );

    return { stream: result, segments, fit };
  }

  private buildFitSegments(
    lapMessages: RawLapMessage[],
    startTimestamp: number | null,
    totalDurationSeconds: number | null,
  ): FitFileSegment[] {
    if (!lapMessages.length || startTimestamp === null) {
      return [];
    }

    const baseSegments: BaseLapSegment[] = lapMessages.map((lap, index) => {
      const startMs = toFitTimestamp(
        lap.startTime ?? lap.start_time ?? lap.start_time_ms,
      );
      const endMs = toFitTimestamp(lap.endTime ?? lap.end_time);
      const timer = toNumber(lap.totalTimerTime ?? lap.total_timer_time);
      const distance = toNumber(lap.totalDistance ?? lap.total_distance);
      // The lap ends where the clock does, pauses included
      const durationSeconds =
        toNumber(lap.totalElapsedTime ?? lap.total_elapsed_time) ?? timer;

      return {
        startMs,
        endMs,
        durationSeconds,
        totals: {
          ...(timer !== null && timer > 0 && { movingTime: timer }),
          ...(distance !== null && distance > 0 && { distance }),
        },
        name:
          typeof lap.name === 'string' && lap.name.trim().length > 0
            ? lap.name.trim()
            : undefined,
        order: index,
      };
    });

    const sanitizedSegments = baseSegments
      .filter(
        (lap): lap is BaseLapSegment & { startMs: number } =>
          typeof lap.startMs === 'number',
      )
      .sort((a, b) => a.startMs - b.startMs);

    if (!sanitizedSegments.length) {
      return [];
    }

    const totalDurationMs =
      typeof totalDurationSeconds === 'number'
        ? totalDurationSeconds * 1000
        : null;

    const normalizedSegments: FitFileSegment[] = [];

    for (let i = 0; i < sanitizedSegments.length; i++) {
      const lap = sanitizedSegments[i];
      let endMs = lap.endMs;

      if (endMs === null && lap.durationSeconds !== null) {
        endMs = lap.startMs + lap.durationSeconds * 1000;
      }

      if (endMs === null && sanitizedSegments[i + 1]) {
        endMs = sanitizedSegments[i + 1].startMs;
      }

      if (endMs === null && totalDurationMs !== null) {
        endMs = startTimestamp + totalDurationMs;
      }

      if (endMs === null || endMs <= lap.startMs) {
        continue;
      }

      const startSeconds = Math.max(
        0,
        Math.round((lap.startMs - startTimestamp) / 1000),
      );
      const endSeconds = Math.max(
        startSeconds + 1,
        Math.round((endMs - startTimestamp) / 1000),
      );

      normalizedSegments.push({
        startTimeSeconds: startSeconds,
        endTimeSeconds: endSeconds,
        orderIndex: normalizedSegments.length,
        name: lap.name,
        totals: lap.totals,
      });
    }

    // Ensure last segment covers entire duration if we know it
    if (
      normalizedSegments.length > 0 &&
      totalDurationSeconds !== null &&
      normalizedSegments[normalizedSegments.length - 1].endTimeSeconds <
        Math.round(totalDurationSeconds)
    ) {
      const last = normalizedSegments[normalizedSegments.length - 1];
      normalizedSegments[normalizedSegments.length - 1] = {
        ...last,
        endTimeSeconds: Math.round(totalDurationSeconds),
      };
    }

    return normalizedSegments;
  }
}
