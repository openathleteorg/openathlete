import { ActivityStream } from '@openathlete/shared';

import {
  roundCadence,
  roundDistance,
  roundElevation,
  roundEnergy,
  roundHeartrate,
  roundPower,
  roundSpeed,
} from './round-activity-values';

export interface SegmentMetrics {
  distance?: number;
  elevation_gain?: number;
  moving_time?: number;
  average_speed?: number;
  max_speed?: number;
  average_cadence?: number;
  average_watts?: number;
  max_watts?: number;
  weighted_average_watts?: number;
  average_heartrate?: number;
  max_heartrate?: number;
  kilojoules?: number;
  average_gap_speed?: number;
  average_normalized_speed?: number;
}

/** Segment metrics as activity_segment columns */
export function toSegmentColumns(metrics: SegmentMetrics) {
  return {
    distance: metrics.distance,
    elevationGain: metrics.elevation_gain,
    movingTime: metrics.moving_time,
    averageSpeed: metrics.average_speed,
    maxSpeed: metrics.max_speed,
    averageCadence: metrics.average_cadence,
    averageWatts: metrics.average_watts,
    maxWatts: metrics.max_watts,
    weightedAverageWatts: metrics.weighted_average_watts,
    averageHeartrate: metrics.average_heartrate,
    maxHeartrate: metrics.max_heartrate,
    kilojoules: metrics.kilojoules,
  };
}

/** Totals the device wrote for a lap: they win over what the samples give */
export interface LapTotals {
  /** Meters */
  distance?: number;
  /** Seconds, pauses excluded */
  movingTime?: number;
}

/** A cumulative series read at `at`, between the two samples around it */
function valueAt(time: number[], values: number[], at: number): number {
  const next = time.findIndex((t) => t >= at);
  if (next === -1) return values[time.length - 1] ?? 0;
  const after = values[next] ?? 0;
  if (next === 0 || time[next] === at) return after;
  const before = values[next - 1] ?? 0;
  const ratio = (at - time[next - 1]) / (time[next] - time[next - 1]);
  return before + (after - before) * ratio;
}

/** Each sample weighs as long as it lasts; missing ones weigh nothing */
function timeWeightedAverage(
  time: number[],
  values: (number | null | undefined)[] | undefined,
): number | undefined {
  if (!values) return undefined;
  let sum = 0;
  let total = 0;
  for (let i = 1; i < time.length; i++) {
    const dt = time[i] - time[i - 1];
    const value = values[i - 1];
    if (dt > 0 && typeof value === 'number' && Number.isFinite(value)) {
      sum += value * dt;
      total += dt;
    }
  }
  return total > 0 ? sum / total : undefined;
}

/**
 * Calculate aggregated metrics for a segment of an activity stream
 * @param stream The full activity stream
 * @param startTimeSeconds Start time of the segment (inclusive, seconds from activity start)
 * @param endTimeSeconds End time of the segment (exclusive, seconds from activity start)
 * @param totals What the device itself says of the segment, when it does
 * @returns Aggregated metrics for the segment
 */
export function calculateSegmentMetrics(
  stream: ActivityStream,
  startTimeSeconds: number,
  endTimeSeconds: number,
  totals: LapTotals = {},
): SegmentMetrics {
  const { time, distance, altitude, heartrate, cadence, watts, gap, norm } =
    stream;

  if (!time || time.length === 0) {
    return {};
  }

  // Find the indices in the time array that correspond to the segment
  let startIndex = 0;
  let endIndex = time.length;

  // Find first index where time >= startTimeSeconds
  for (let i = 0; i < time.length; i++) {
    if (time[i] >= startTimeSeconds) {
      startIndex = i;
      break;
    }
  }

  // Find first index where time >= endTimeSeconds
  for (let i = startIndex; i < time.length; i++) {
    if (time[i] >= endTimeSeconds) {
      endIndex = i;
      break;
    }
  }

  // If endTimeSeconds is beyond the last time point, use the last index
  if (endIndex === time.length && time[time.length - 1] < endTimeSeconds) {
    endIndex = time.length;
  }

  if (startIndex >= endIndex) {
    return {};
  }

  const segmentTime = time.slice(startIndex, endIndex);
  const segmentDistance = distance?.slice(startIndex, endIndex);
  const segmentAltitude = altitude?.slice(startIndex, endIndex);
  const segmentHeartrate = heartrate?.slice(startIndex, endIndex);
  const segmentCadence = cadence?.slice(startIndex, endIndex);
  const segmentWatts = watts?.slice(startIndex, endIndex);
  const segmentGap = gap?.slice(startIndex, endIndex);
  const segmentNorm = norm?.slice(startIndex, endIndex);

  const metrics: SegmentMetrics = {};

  // Distance and time run from boundary to boundary: watches sample every few
  // seconds, so stopping at the last sample inside would lose the lap's end
  const from = Math.max(startTimeSeconds, time[0]);
  const to = Math.min(endTimeSeconds, time[time.length - 1]);
  const covered = Math.max(0, to - from);
  const meters =
    totals.distance ??
    (distance?.length
      ? valueAt(time, distance, to) - valueAt(time, distance, from)
      : undefined);
  const seconds = totals.movingTime ?? covered;
  if (meters !== undefined) metrics.distance = roundDistance(meters);
  metrics.moving_time = Math.round(seconds);
  if (meters !== undefined && seconds > 0)
    metrics.average_speed = roundSpeed(meters / seconds) ?? undefined;

  // Calculate elevation gain
  // Across a gap, the climb is read between the altitudes on either side
  const knownAltitude = segmentAltitude?.filter((a) => a !== null);
  if (knownAltitude && knownAltitude.length > 1) {
    let elevationGain = 0;
    for (let i = 1; i < knownAltitude.length; i++) {
      const delta = knownAltitude[i] - knownAltitude[i - 1];
      if (delta > 0) {
        elevationGain += delta;
      }
    }
    metrics.elevation_gain = roundElevation(elevationGain);
  }

  // Calculate max speed
  if (segmentDistance && segmentTime.length > 1) {
    const speeds: number[] = [];
    for (let i = 1; i < segmentTime.length; i++) {
      const dt = segmentTime[i] - segmentTime[i - 1];
      const dd = (segmentDistance[i] ?? 0) - (segmentDistance[i - 1] ?? 0);
      if (dt > 0) {
        speeds.push(dd / dt);
      }
    }
    if (speeds.length > 0) {
      metrics.max_speed = roundSpeed(Math.max(...speeds)) ?? undefined;
    }
  }

  // Calculate average and max heartrate
  if (segmentHeartrate && segmentHeartrate.length > 0) {
    const validHr = segmentHeartrate.filter(
      // null or 0 is a gap in the recording, not a heart rate
      (hr): hr is number => hr !== null && Number.isFinite(hr) && hr > 0,
    );
    if (validHr.length > 0) {
      const sum = validHr.reduce((a, b) => a + b, 0);
      metrics.average_heartrate =
        roundHeartrate(sum / validHr.length) ?? undefined;
      metrics.max_heartrate = roundHeartrate(Math.max(...validHr)) ?? undefined;
    }
  }

  // Calculate average and max cadence
  if (segmentCadence && segmentCadence.length > 0) {
    const validCadence = segmentCadence.filter(
      (c) => c !== null && c !== undefined && Number.isFinite(c),
    ) as number[];
    if (validCadence.length > 0) {
      const sum = validCadence.reduce((a, b) => a + b, 0);
      metrics.average_cadence =
        roundCadence(sum / validCadence.length) ?? undefined;
    }
  }

  // Calculate average, max, and weighted average power
  if (segmentWatts && segmentWatts.length > 0) {
    const validWatts = segmentWatts.filter(
      (w) => w !== null && w !== undefined && Number.isFinite(w),
    ) as number[];
    if (validWatts.length > 0) {
      const sum = validWatts.reduce((a, b) => a + b, 0);
      metrics.average_watts = roundPower(sum / validWatts.length) ?? undefined;
      metrics.max_watts = roundPower(Math.max(...validWatts)) ?? undefined;

      metrics.weighted_average_watts =
        roundPower(timeWeightedAverage(segmentTime, segmentWatts)) ?? undefined;
    }
  }

  metrics.average_gap_speed =
    roundSpeed(timeWeightedAverage(segmentTime, segmentGap)) ?? undefined;
  metrics.average_normalized_speed =
    roundSpeed(timeWeightedAverage(segmentTime, segmentNorm)) ?? undefined;

  // Calculate kilojoules (energy) from power
  if (metrics.average_watts && metrics.moving_time) {
    // Energy (kJ) = Power (W) * Time (s) / 1000
    metrics.kilojoules =
      roundEnergy((metrics.average_watts * metrics.moving_time) / 1000) ??
      undefined;
  }

  return metrics;
}
