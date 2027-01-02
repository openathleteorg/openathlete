import { ActivityStream, SPORT_TYPE } from '@openathlete/shared';

import { XAxisKind } from './stream-range';
import {
  FIXED_EXTENTS,
  TrackKey,
  buildChartRows,
  sportTrackOrder,
} from './tracks';

/**
 * What two activities are lined up on: distance covered, time since the
 * start, or time on the timer, which skips pauses so that a stop at a
 * crossing does not shift the rest of the activity.
 */
export type ComparisonAxis = 'distance' | 'time' | 'moving';

/** The single-activity axis that writes a comparison axis's values */
export const axisFormat = (axis: ComparisonAxis): XAxisKind =>
  axis === 'distance' ? 'distance' : 'time';

const hasTimerPauses = (stream: ActivityStream | undefined) =>
  !!stream?.timerPaused?.some((paused) => paused === 1);

/**
 * A series made non-decreasing and starting from 0, so that it can be
 * searched. It starts from its first finite value: a recording can begin
 * with a dropout.
 */
function nonDecreasing(values: number[]): number[] {
  const offset = values.find((value) => Number.isFinite(value)) ?? 0;
  let max = -Infinity;
  return values.map((value) => {
    if (Number.isFinite(value) && value - offset > max) max = value - offset;
    return Math.max(max, 0);
  });
}

/**
 * Where each sample of an activity lies on an axis, from 0 at its start.
 * Undefined when the activity cannot be read on that axis: no time, or a
 * distance that never progresses (indoors, or recorded without one).
 */
export function comparisonXSeries(
  stream: ActivityStream | undefined,
  axis: ComparisonAxis,
): number[] | undefined {
  const time = stream?.time;
  if (!time?.length) return undefined;
  switch (axis) {
    case 'distance': {
      const distance = stream?.distance;
      if (!distance || distance.length < time.length) return undefined;
      const x = nonDecreasing(distance.slice(0, time.length));
      // A dropout or a backwards jump can change the raw samples without
      // moving the plotted distance past the start.
      return x[x.length - 1] > 0 ? x : undefined;
    }
    case 'time':
      return nonDecreasing(time);
    case 'moving': {
      // An interval the timer was paused for takes no room
      const x = [0];
      for (let i = 1; i < time.length; i++) {
        const dt = time[i] - time[i - 1];
        const paused = stream?.timerPaused?.[i - 1] === 1;
        x.push(x[i - 1] + (paused || !(dt > 0) ? 0 : dt));
      }
      return x;
    }
  }
}

/**
 * The axes both activities can be read on: distance when both have one,
 * time, and the timer's time when both paused. Only FIT recordings say when
 * the timer paused, so one without pauses may simply not know: its moving
 * time would be its elapsed time under the wrong name.
 */
export function comparisonAxes(
  a: ActivityStream | undefined,
  b: ActivityStream | undefined,
): ComparisonAxis[] {
  const axes: ComparisonAxis[] = [];
  if (comparisonXSeries(a, 'distance') && comparisonXSeries(b, 'distance'))
    axes.push('distance');
  axes.push('time');
  if (hasTimerPauses(a) && hasTimerPauses(b)) axes.push('moving');
  return axes;
}

/** One activity on the comparison's axis */
export interface ComparedSeries {
  /** Each sample's position, non-decreasing */
  x: number[];
  /** The values of the tracks it recorded, one per sample */
  values: Partial<Record<TrackKey, (number | null)[]>>;
  /**
   * 1 when the timer was paused until the next sample. Only on elapsed time:
   * moving time leaves pauses out, and distance does not tell them.
   */
  paused?: number[];
}

export interface StreamComparison {
  axis: ComparisonAxis;
  /** What either activity recorded, in the order the sport reads them */
  tracks: TrackKey[];
  a: ComparedSeries | null;
  b: ComparedSeries | null;
  /** From the start to where the longer activity ends */
  domain: [number, number];
}

function comparedSeries(
  stream: ActivityStream | undefined,
  sport: SPORT_TYPE,
  axis: ComparisonAxis,
): ComparedSeries | null {
  const x = comparisonXSeries(stream, axis);
  if (!stream || !x) return null;
  // The same smoothed values as the activity page's charts
  const { rows, tracks } = buildChartRows(stream, sport, 'time');
  const values: ComparedSeries['values'] = {};
  for (const track of tracks) {
    const samples = rows.map((row) => {
      const v = row[track];
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    });
    if (samples.some((v) => v !== null)) values[track] = samples;
  }
  if (!Object.keys(values).length) return null;
  return {
    x,
    values,
    paused: axis === 'time' ? stream.timerPaused : undefined,
  };
}

/**
 * Two activities on one axis, each sample at its own position: two
 * recordings are never sampled alike, so they line up by distance or time,
 * never by sample.
 */
export function compareStreams(
  a: ActivityStream | undefined,
  b: ActivityStream | undefined,
  sport: SPORT_TYPE,
  axis: ComparisonAxis,
): StreamComparison {
  const seriesA = comparedSeries(a, sport, axis);
  const seriesB = comparedSeries(b, sport, axis);
  const recorded = new Set([
    ...Object.keys(seriesA?.values ?? {}),
    ...Object.keys(seriesB?.values ?? {}),
  ]);
  const end = Math.max(
    seriesA?.x[seriesA.x.length - 1] ?? 0,
    seriesB?.x[seriesB.x.length - 1] ?? 0,
  );
  return {
    axis,
    tracks: sportTrackOrder(sport).filter((track) => recorded.has(track)),
    a: seriesA,
    b: seriesB,
    domain: [0, end > 0 ? end : 1],
  };
}

/**
 * What an activity read at a point of the axis: a value, a pause of its
 * timer, or nothing (outside the activity, or not recorded there).
 */
export type Reading =
  { state: 'value'; value: number } | { state: 'paused' } | { state: 'none' };

const NONE: Reading = { state: 'none' };

/** Last index whose position is at or before `x`, -1 if none */
function lastAtOrBefore(x: number[], at: number): number {
  let lo = 0;
  let hi = x.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (x[mid] <= at) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/**
 * A track's value at `at` on the axis, interpolated between the samples on
 * either side. Next to a gap in the track, the nearer sample answers, so a
 * dropout or a stop shows as such rather than as a made-up value.
 */
export function readingAt(
  series: ComparedSeries | null,
  track: TrackKey,
  at: number,
): Reading {
  const values = series?.values[track];
  if (!series || !values) return NONE;
  const { x } = series;
  const n = x.length;
  if (!n || at < x[0] || at > x[n - 1]) return NONE;

  const i = lastAtOrBefore(x, at);
  const value = (index: number): Reading => {
    const v = values[index];
    return v === null || v === undefined || !Number.isFinite(v)
      ? NONE
      : { state: 'value', value: v };
  };
  if (i >= n - 1 || x[i] === at) return value(i);

  const next = i + 1;
  // The time a paused timer let pass (set on elapsed time only)
  if (series.paused?.[i] === 1) return { state: 'paused' };
  const before = values[i];
  const after = values[next];
  const share = (at - x[i]) / (x[next] - x[i]);
  if (
    before === null ||
    before === undefined ||
    after === null ||
    after === undefined
  )
    return value(share < 0.5 ? i : next);
  return { state: 'value', value: before + (after - before) * share };
}

/**
 * The extent of a track over both activities, padded, for a shared scale, or
 * its fixed one
 */
export function trackExtent(
  comparison: StreamComparison,
  track: TrackKey,
): [number, number] | null {
  let min = Infinity;
  let max = -Infinity;
  for (const series of [comparison.a, comparison.b]) {
    for (const v of series?.values[track] ?? []) {
      if (v === null || !Number.isFinite(v)) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (min > max) return null;
  const fixed = FIXED_EXTENTS[track];
  if (fixed) return fixed;
  const pad = (max - min) * 0.05 || 1;
  return [min - pad, max + pad];
}
