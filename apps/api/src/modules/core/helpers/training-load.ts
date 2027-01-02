import { MetricType } from '@openathlete/database';
import { ActivityStream } from '@openathlete/shared';

import {
  EWMA_ALPHA_ATL,
  EWMA_ALPHA_CTL,
  PLANNED_LOAD_DEFAULT_RPE,
  PLANNED_LOAD_HRR_BASE,
  PLANNED_LOAD_HRR_SLOPE,
  TRIMP_COEFFICIENT_K_FEMALE,
  TRIMP_COEFFICIENT_K_MALE,
  TRIMP_COEFFICIENT_Y_FEMALE,
  TRIMP_COEFFICIENT_Y_MALE,
} from 'src/common/constants/training-formulas.constants';
import { validTimeZone, zonedClock } from 'src/common/utils/time-zone';

import { MAX_SAMPLE_HOLD } from './record';

/**
 * Training load is bucketed by calendar day: entries are stored at midnight
 * (UTC midnight, as a @db.Date value) and keyed by `YYYY-MM-DD`. The day an
 * activity belongs to is resolved in the athlete's timezone when their user
 * has one set (UTC otherwise), so a late-evening session lands on the
 * athlete's local day instead of the next UTC day. Every helper below works
 * on date parts so results do not depend on the server timezone.
 */

export type TrimpGender = 'male' | 'female';

export interface TrimpResult {
  value: number;
  avgHr: number;
  duration: number; // seconds
}

export function toUtcDateKey(date: Date): string {
  return date.toISOString().split('T')[0];
}

/**
 * Calendar day (`YYYY-MM-DD`) an instant falls on in `timeZone`, or in UTC
 * when no zone is given or it is not a valid IANA name — the day a training
 * load entry belongs to. Built on the shared zoned-clock utilities so the
 * "activity day = local day" convention matches the rest of the API (and
 * keeps the formatter cache).
 */
export function toZonedDateKey(date: Date, timeZone?: string | null): string {
  return zonedClock(date, validTimeZone(timeZone)).date;
}

/**
 * UTC midnight of the calendar day `date` falls on in `timeZone` — the shape
 * `TrainingLoadEntry.date` is stored in (@db.Date, no time component).
 * Named apart from common/utils `startOfZonedDay` (date-key string in, local
 * midnight instant out) to avoid two same-named helpers with different
 * contracts.
 */
export function activityDayStart(date: Date, timeZone?: string | null): Date {
  const [year, month, day] = toZonedDateKey(date, timeZone)
    .split('-')
    .map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function startOfUtcDay(date: Date): Date {
  const result = new Date(date);
  result.setUTCHours(0, 0, 0, 0);
  return result;
}

export function addUtcDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

/**
 * Monday (UTC midnight) of the UTC week containing `date`.
 */
export function getUtcWeekStart(date: Date): Date {
  const result = startOfUtcDay(date);
  const daysSinceMonday = (result.getUTCDay() + 6) % 7;
  return addUtcDays(result, -daysSinceMonday);
}

function getTrimpCoefficients(gender: TrimpGender) {
  return gender === 'female'
    ? { k: TRIMP_COEFFICIENT_K_FEMALE, y: TRIMP_COEFFICIENT_Y_FEMALE }
    : { k: TRIMP_COEFFICIENT_K_MALE, y: TRIMP_COEFFICIENT_Y_MALE };
}

/**
 * Banister TRIMP for `minutes` spent at `hr`:
 * minutes × HRr × y × e^(k × HRr), with HRr = (HR - HRrest) / (HRmax - HRrest)
 */
function trimpAt(
  hr: number,
  minutes: number,
  hrMax: number,
  hrRest: number,
  gender: TrimpGender,
): number {
  const hrFraction = (hr - hrRest) / (hrMax - hrRest);
  if (hrFraction <= 0) {
    return 0;
  }
  const { k, y } = getTrimpCoefficients(gender);
  return minutes * hrFraction * y * Math.exp(k * hrFraction);
}

/**
 * TRIMP integrated over a second-by-second heart rate stream.
 *
 * Missing samples (null) are a dropout of the sensor, not rest: that time
 * counts at the mean load of the time measured, instead of adding nothing.
 */
export function calculateTrimpFromStream(
  stream: Pick<ActivityStream, 'heartrate' | 'time'>,
  hrMax: number,
  hrRest: number,
  gender: TrimpGender = 'male',
): TrimpResult {
  const { heartrate, time } = stream;
  if (!heartrate || !time) {
    throw new Error('Heart rate or time data not available');
  }

  let value = 0;
  let totalHr = 0;
  let validPoints = 0;
  let measured = 0;
  let missing = 0;

  for (let i = 1; i < time.length; i++) {
    const hr = heartrate[i];
    const minutes = (time[i] - time[i - 1]) / 60;
    if (!(minutes > 0)) continue;
    if (hr === null) {
      missing += minutes;
      continue;
    }
    measured += minutes;

    if (hr && hr > hrRest) {
      value += trimpAt(hr, minutes, hrMax, hrRest, gender);
      totalHr += hr;
      validPoints++;
    }
  }

  return {
    value: measured > 0 ? (value * (measured + missing)) / measured : 0,
    avgHr: validPoints > 0 ? totalHr / validPoints : 0,
    duration: time[time.length - 1] ?? 0,
  };
}

/**
 * TRIMP estimated from average heart rate, for activities without a heart
 * rate stream (manual entries, imports without streams).
 */
export function calculateTrimpFromAverage(
  averageHr: number,
  durationSeconds: number,
  hrMax: number,
  hrRest: number,
  gender: TrimpGender = 'male',
): TrimpResult {
  return {
    value: trimpAt(averageHr, durationSeconds / 60, hrMax, hrRest, gender),
    avgHr: averageHr,
    duration: durationSeconds,
  };
}

/**
 * Normalized Power smooths power over a 30-second moving average (Coggan). The
 * window is expressed in seconds so it also holds on streams resampled to a
 * cadence other than 1 Hz.
 */
const NORMALIZED_POWER_WINDOW_SECONDS = 30;

export type TssMethod = 'STREAM';

export interface TssResult {
  value: number; // Training Stress Score
  normalizedPower: number; // watts the TSS was derived from
  ftp: number; // functional threshold power the TSS was scored against
  intensityFactor: number; // normalizedPower / ftp
  duration: number; // seconds
  method: TssMethod;
}

/**
 * Normalized Power (NP): the 30-second moving average of power is raised to the
 * fourth power, averaged over the ride, and the fourth root is taken. It
 * over-weights high efforts, which is what makes NP a better intensity proxy
 * than average power. When `time` is supplied the window is trailing and
 * time-based; otherwise samples are assumed to be ~1 s apart.
 *
 * Missing samples (null or non-finite) are a dropout of the power meter, not
 * coasting: each window averages the samples it has, and one without any does
 * not count. Real 0 W samples do.
 */
export function calculateNormalizedPower(
  watts: (number | null)[],
  time?: number[],
  windowSeconds: number = NORMALIZED_POWER_WINDOW_SECONDS,
): number {
  const sampleCount = watts.length;
  const timed = time?.length === sampleCount ? time : null;
  let sumOfFourthPowers = 0;
  let averagedSamples = 0;
  let windowStart = 0;
  let windowSum = 0;
  let windowSamples = 0;
  const count = (value: number | null, sign: 1 | -1) => {
    if (value === null || !Number.isFinite(value)) return;
    windowSum += sign * value;
    windowSamples += sign;
  };

  for (let i = 0; i < sampleCount; i++) {
    count(watts[i], 1);
    // With timestamps, the window is the closed interval
    // [t - windowSeconds, t]: a sample exactly windowSeconds old is still in
    // it, so a 1 Hz stream holds 31 samples across a 30 s span. Without them,
    // samples are assumed ~1 s apart and it holds windowSeconds samples.
    while (
      timed
        ? timed[i] - timed[windowStart] > windowSeconds
        : i - windowStart >= windowSeconds
    ) {
      count(watts[windowStart++], -1);
    }
    if (windowSamples === 0) continue;
    sumOfFourthPowers += (windowSum / windowSamples) ** 4;
    averagedSamples++;
  }

  if (averagedSamples === 0) {
    return 0;
  }
  return (sumOfFourthPowers / averagedSamples) ** (1 / 4);
}

/**
 * Training Stress Score from normalized power, FTP and duration:
 * TSS = IF² x hours x 100, with IF = NP / FTP. Returns 0 (rather than throwing)
 * when any input is unusable, so a missing or zero FTP degrades gracefully.
 */
export function calculateTss(
  normalizedPower: number,
  ftp: number,
  durationSeconds: number,
): { value: number; intensityFactor: number } {
  if (
    !Number.isFinite(normalizedPower) ||
    normalizedPower <= 0 ||
    !Number.isFinite(ftp) ||
    ftp <= 0 ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0
  ) {
    return { value: 0, intensityFactor: 0 };
  }
  const intensityFactor = normalizedPower / ftp;
  const hours = durationSeconds / 3600;
  return { value: intensityFactor ** 2 * hours * 100, intensityFactor };
}

/**
 * Least share of the recorded time that must carry power for a TSS: below it,
 * a few minutes of power would stand for a whole ride. A starting point
 * (#398), not an established threshold.
 */
const MIN_POWER_COVERAGE = 0.8;

/** Too much of the activity lacks power to score it: expected, not a failure */
export class InsufficientPowerCoverageError extends Error {
  constructor(coverage: number) {
    super(
      `POWER_TSS requires power over at least ${MIN_POWER_COVERAGE * 100} % of the recorded time; this activity has ${Math.floor(coverage * 100)} %`,
    );
    this.name = 'InsufficientPowerCoverageError';
  }
}

/**
 * TSS integrated over a second-by-second power stream. Mirrors
 * calculateTrimpFromStream: the power stream is the source of truth, recorded
 * averages are only a fallback. Throws InsufficientPowerCoverageError when
 * power is missing from too much of the recorded time.
 */
export function calculateTssFromStream(
  stream: Pick<ActivityStream, 'watts' | 'time'>,
  ftp: number,
): TssResult {
  const { watts, time } = stream;
  if (!watts || !time || watts.length === 0) {
    throw new Error('Power or time data not available');
  }
  // A stop is not training time, whether the device leaves the samples of a
  // pause out or not
  let duration = 0;
  let powered = 0;
  for (let i = 1; i < time.length; i++) {
    const held = Math.min(Math.max(0, time[i] - time[i - 1]), MAX_SAMPLE_HOLD);
    duration += held;
    if (Number.isFinite(watts[i - 1])) powered += held;
  }
  if (powered < duration * MIN_POWER_COVERAGE)
    throw new InsufficientPowerCoverageError(powered / duration);
  const normalizedPower = calculateNormalizedPower(watts, time);
  const { value, intensityFactor } = calculateTss(
    normalizedPower,
    ftp,
    duration,
  );
  return {
    value,
    normalizedPower,
    ftp,
    intensityFactor,
    duration,
    method: 'STREAM',
  };
}

export interface HeartRateProfile {
  hrMax: number;
  hrRest: number;
  /** Lactate threshold HR, only to read targets set as a share of it */
  hrThreshold?: number;
  /**
   * VMA and threshold pace, as speeds in km/h like their metrics: only to
   * read the pace targets of planned sessions
   */
  vma?: number;
  paceThreshold?: number;
  gender: TrimpGender;
}

/** The metrics `getHeartRateProfile` reads, to fetch their latest values */
export const PLANNED_LOAD_METRICS = [
  MetricType.HR_MAX,
  MetricType.HR_REST,
  MetricType.HR_THRESHOLD,
  MetricType.VMA,
  MetricType.PACE_THRESHOLD,
] as const;

/**
 * Resolves the athlete's heart rate profile from their latest recorded
 * metrics and gender. Both HR_MAX and HR_REST are required; HR_THRESHOLD,
 * VMA and PACE_THRESHOLD are optional.
 */
export function getHeartRateProfile(
  metrics: Array<{ type: MetricType | string; value: number }>,
  gender: string | null | undefined,
): HeartRateProfile | null {
  const latest = new Map<MetricType | string, number>();
  for (const metric of metrics) {
    if (!latest.has(metric.type)) latest.set(metric.type, metric.value);
  }
  const hrMax = latest.get(MetricType.HR_MAX);
  const hrRest = latest.get(MetricType.HR_REST);
  if (hrMax == null || hrRest == null) return null;
  const hrThreshold = latest.get(MetricType.HR_THRESHOLD);
  const vma = latest.get(MetricType.VMA);
  const paceThreshold = latest.get(MetricType.PACE_THRESHOLD);
  return {
    hrMax,
    hrRest,
    ...(hrThreshold != null ? { hrThreshold } : {}),
    ...(vma != null ? { vma } : {}),
    ...(paceThreshold != null ? { paceThreshold } : {}),
    gender: gender === 'FEMALE' ? 'female' : 'male',
  };
}

export type PlannedTrimpEstimationMethod =
  | 'WORKOUT_HR_TARGETS'
  /**
   * Some step read its heart rate or its duration from a pace, or its
   * duration from the pace its heart rate brings
   */
  | 'WORKOUT_PACE_TARGETS'
  | 'DURATION_RPE';

export interface PlannedTrimpEstimate {
  value: number;
  method: PlannedTrimpEstimationMethod;
}

/**
 * Minimal persisted workout shape used by the deterministic estimator. A step
 * is supported when it is timed and has a heart rate (HEARTRATE target or
 * HEARTRATE zone) or, in running, a pace (PACE target, share of VMA or of
 * threshold pace, PACE zone); a distance step needs a pace or, in running, a
 * heart rate to know how long it lasts. Every top-level step (and every child of a repeat) must be
 * supported; otherwise the workout is considered partial and goes to the AI
 * estimate, or duration/RPE.
 */
export interface PlannedWorkoutStep {
  durationType: string;
  durationValue?: number | null;
  targets?: PlannedWorkoutTarget[];
  repeatBlock?: {
    repetitions: number;
    childSteps?: PlannedWorkoutStep[];
  } | null;
}

export interface PlannedWorkoutTarget {
  targetType: string;
  targetMin?: number | null;
  targetMax?: number | null;
  targetValue?: number | null;
  metricType?: string | null;
}

export interface PlannedHeartRateZone {
  trainingZoneId: number;
  type: string;
  values: Array<{
    min: number;
    max: number;
    sports?: readonly string[] | null;
  }>;
}

export interface PlannedTrimpEstimationInput {
  goalDuration?: number | null;
  // Stored on its native 0–1 scale. Presentation is responsible for 0–10.
  goalRpe?: number | null;
  sport?: string | null;
  workout?: { steps?: PlannedWorkoutStep[] } | null;
  zones?: PlannedHeartRateZone[];
  profile: HeartRateProfile | null | undefined;
}

function hasUsableHeartRateProfile(
  profile: HeartRateProfile | null | undefined,
): profile is HeartRateProfile {
  return Boolean(
    profile &&
    Number.isFinite(profile.hrMax) &&
    Number.isFinite(profile.hrRest) &&
    profile.hrMax > profile.hrRest &&
    profile.hrRest >= 0,
  );
}

function midpointOrValue(target: PlannedWorkoutTarget): number | null {
  if (target.targetMin != null || target.targetMax != null) {
    if (
      !Number.isFinite(target.targetMin) ||
      !Number.isFinite(target.targetMax) ||
      target.targetMin! > target.targetMax!
    ) {
      return null;
    }
    return (target.targetMin! + target.targetMax!) / 2;
  }
  return Number.isFinite(target.targetValue) ? target.targetValue! : null;
}

function resolveExplicitHeartRateTarget(
  target: PlannedWorkoutTarget,
  profile: HeartRateProfile,
): number | null {
  if (target.targetType !== 'HEARTRATE') return null;
  const value = midpointOrValue(target);
  if (value == null) return null;

  switch (target.metricType) {
    case null:
    case undefined:
      return value;
    case 'HR_MAX':
      return value >= 0 && value <= 1 ? value * profile.hrMax : null;
    case 'HR_RESERVE':
      return value >= 0 && value <= 1
        ? profile.hrRest + value * (profile.hrMax - profile.hrRest)
        : null;
    // Threshold targets go above 100% (a VO2max interval at 105% LTHR)
    case 'HR_THRESHOLD':
      return profile.hrThreshold && value > 0 && value <= 1.2
        ? value * profile.hrThreshold
        : null;
    case 'HR_REST':
      return null;
    default:
      return null;
  }
}

/**
 * The one value of a zone that applies to the sport: the sport's own, else
 * the zone's value for every sport. Null when none or several apply.
 */
function zoneValueForSport(
  target: PlannedWorkoutTarget,
  zones: PlannedHeartRateZone[],
  sport: string | null | undefined,
  type: 'HEARTRATE' | 'PACE',
): { min: number; max: number } | null {
  if (target.targetType !== 'ZONE' || !Number.isFinite(target.targetValue)) {
    return null;
  }
  const zone = zones.find(
    (candidate) =>
      candidate.trainingZoneId === target.targetValue &&
      candidate.type === type,
  );
  if (!zone) return null;

  const specific = zone.values.filter(
    (value) => sport && value.sports?.includes(sport),
  );
  const generic = zone.values.filter(
    (value) => !value.sports || value.sports.length === 0,
  );
  const values = specific.length ? specific : generic;
  if (values.length !== 1) return null;

  const [value] = values;
  if (
    !Number.isFinite(value.min) ||
    !Number.isFinite(value.max) ||
    value.min > value.max
  ) {
    return null;
  }
  return value;
}

/**
 * The heart rate a zone asks for: its middle. The outer zones are usually
 * open: the zone models start the easiest one at 0 bpm and end the hardest
 * one at 250, and the default zones run from 0 to 220. Their middle is no
 * heart rate anyone trains at (71 bpm for an easiest zone of 0-142, over HR
 * max for the hardest), so a limit beyond resting HR or HR max, open as in
 * `heartRateToPercentage`, is read as follows:
 * - a zone open below resting HR is read at its top, the heart rate the
 *   athlete stays just under. Its middle once capped at resting HR would
 *   still be far below any easy run, the more so the fitter the athlete;
 * - a zone open above HR max is capped at HR max, then read at its middle:
 *   its start alone would understate the hardest zone when it starts low, as
 *   the default zone 5 does for a fit athlete (164 bpm, under their
 *   threshold).
 * A zone open on both sides says nothing of the effort; a zone out of the
 * athlete's range is refused by the caller.
 */
function resolveHeartRateZoneTarget(
  target: PlannedWorkoutTarget,
  zones: PlannedHeartRateZone[],
  sport: string | null | undefined,
  profile: HeartRateProfile,
): number | null {
  const value = zoneValueForSport(target, zones, sport, 'HEARTRATE');
  if (!value) return null;
  const openBelow = value.min <= profile.hrRest;
  const openAbove = value.max >= profile.hrMax;
  if (openBelow && openAbove) return null;
  if (openBelow) return value.max;
  return (value.min + Math.min(value.max, profile.hrMax)) / 2;
}

function resolveHeartRateTargets(
  targets: PlannedWorkoutTarget[] | undefined,
  zones: PlannedHeartRateZone[],
  sport: string | null | undefined,
  profile: HeartRateProfile,
): number[] {
  return (targets ?? [])
    .map(
      (target) =>
        resolveExplicitHeartRateTarget(target, profile) ??
        resolveHeartRateZoneTarget(target, zones, sport, profile),
    )
    .filter((value): value is number => value != null)
    .filter((value) => value >= profile.hrRest && value <= profile.hrMax);
}

/** VMA and threshold pace are running speeds: no pace load in other sports */
const PACE_LOAD_SPORTS = new Set(['RUNNING', 'TRAIL_RUNNING', 'VIRTUAL_RUN']);

/** Shares of VMA or threshold pace a session can sensibly ask for */
const MAX_PACE_SHARE = 1.5;

/**
 * Speed (m/s) a pace target asks for. Absolute PACE targets are stored in
 * m/s, shares of VMA or threshold pace as 0–1 of a metric in km/h, and pace
 * zones in decimal minutes per km. Null when the reference is missing: no
 * population default stands in for the athlete's own pace.
 */
function resolvePaceTargetSpeed(
  target: PlannedWorkoutTarget,
  zones: PlannedHeartRateZone[],
  sport: string | null | undefined,
  profile: HeartRateProfile,
): number | null {
  if (target.targetType === 'ZONE') {
    const value = zoneValueForSport(target, zones, sport, 'PACE');
    // A zone open on one side (0 min/km) has no midpoint
    if (!value || !(value.min > 0)) return null;
    const toSpeed = (minutesPerKm: number) => 1000 / (minutesPerKm * 60);
    return (toSpeed(value.min) + toSpeed(value.max)) / 2;
  }
  if (target.targetType !== 'PACE') return null;
  const value = midpointOrValue(target);
  if (value == null || !(value > 0)) return null;

  const share = (referenceKmh: number | undefined) =>
    referenceKmh != null && referenceKmh > 0 && value <= MAX_PACE_SHARE
      ? (value * referenceKmh) / 3.6
      : null;
  switch (target.metricType) {
    case null:
    case undefined:
      return value;
    case 'VMA':
      return share(profile.vma);
    case 'PACE_THRESHOLD':
      return share(profile.paceThreshold);
    default:
      return null;
  }
}

/**
 * Heart rate a steady run at `speed` (m/s) brings, so that a pace session
 * gets a TRIMP on the same scale as heart rate sessions and activities.
 *
 * The share of heart rate reserve grows in proportion to speed, from resting
 * HR when standing still. Two well-established relations give it: the ACSM
 * running equation (VO2 = 3.5 + 0.2 × speed in m/min) makes the oxygen
 * uptake above rest proportional to speed, and the share of HR reserve
 * tracks the share of VO2 reserve (Swain & Leutholtz, 1997). Running at VMA
 * (vVO2max) thus sits at HR max, and 80% of VMA at 80% of HR reserve.
 *
 * When the athlete has both a threshold pace and a threshold HR, the line
 * goes through that pair instead: it is measured on them, and takes in their
 * economy and their own HR at a given effort better than the population
 * relation. Otherwise VMA anchors it at HR max. Without either the step is
 * not estimable, and the session falls back as before.
 *
 * Faster than the anchor allows, HR stops at HR max. Short fast repetitions
 * are slightly overstated, as HR lags behind effort; the recoveries between
 * them are slightly understated for the same reason, which offsets it.
 *
 * Matching pace zones to heart rate zones of the same index was set aside:
 * an absolute pace between zones or outside them has no match, and athletes'
 * pace and HR zone sets often come from unrelated models.
 */
function heartRateAtSpeed(
  speed: number,
  profile: HeartRateProfile,
): number | null {
  const anchor = speedAnchor(profile);
  if (!anchor || !(speed > 0)) return null;
  const share = Math.min(1, (anchor.reserveShare * speed) / anchor.speed);
  return profile.hrRest + share * (profile.hrMax - profile.hrRest);
}

/**
 * Speed (m/s) of a steady run at `hr`: the line of `heartRateAtSpeed` read
 * the other way, so that a distance step with a heart rate target gets a
 * duration. Null without the anchor, and at or below resting HR, where the
 * line gives no speed.
 */
function speedAtHeartRate(
  hr: number,
  profile: HeartRateProfile,
): number | null {
  const anchor = speedAnchor(profile);
  if (!anchor || !(hr > profile.hrRest)) return null;
  const share = (hr - profile.hrRest) / (profile.hrMax - profile.hrRest);
  return (anchor.speed * share) / anchor.reserveShare;
}

/** The point the line of `heartRateAtSpeed` goes through, or null */
function speedAnchor(
  profile: HeartRateProfile,
): { speed: number; reserveShare: number } | null {
  if (
    profile.paceThreshold != null &&
    profile.paceThreshold > 0 &&
    profile.hrThreshold != null &&
    profile.hrThreshold > profile.hrRest &&
    profile.hrThreshold <= profile.hrMax
  ) {
    return {
      speed: profile.paceThreshold / 3.6,
      reserveShare:
        (profile.hrThreshold - profile.hrRest) /
        (profile.hrMax - profile.hrRest),
    };
  }
  if (profile.vma != null && profile.vma > 0) {
    return { speed: profile.vma / 3.6, reserveShare: 1 };
  }
  return null;
}

interface StepIntensity {
  hr: number;
  /** m/s, when the step names one pace */
  speed: number | null;
  fromPace: boolean;
}

/**
 * A heart rate target wins over a pace on the same step: it is what TRIMP
 * reads. The pace then only gives a distance step its duration. Several
 * targets of the same kind can conflict; do not guess which one the athlete
 * will follow.
 */
function resolveStepIntensity(
  targets: PlannedWorkoutTarget[] | undefined,
  zones: PlannedHeartRateZone[],
  sport: string | null | undefined,
  profile: HeartRateProfile,
): StepIntensity | null {
  const heartRates = resolveHeartRateTargets(targets, zones, sport, profile);
  const speeds =
    sport && PACE_LOAD_SPORTS.has(sport)
      ? (targets ?? [])
          .map((target) =>
            resolvePaceTargetSpeed(target, zones, sport, profile),
          )
          .filter((value): value is number => value != null)
      : [];
  const speed = speeds.length === 1 ? speeds[0] : null;

  if (heartRates.length > 1) return null;
  if (heartRates.length === 1) {
    return { hr: heartRates[0], speed, fromPace: false };
  }
  const hr = speed != null ? heartRateAtSpeed(speed, profile) : null;
  return hr == null ? null : { hr, speed, fromPace: true };
}

function estimateSteps(
  steps: PlannedWorkoutStep[],
  zones: PlannedHeartRateZone[],
  sport: string | null | undefined,
  profile: HeartRateProfile,
): { value: number; fromPace: boolean } | null {
  let total = 0;
  let fromPace = false;

  for (const step of steps) {
    if (step.repeatBlock) {
      const repetitions = step.repeatBlock.repetitions;
      const children = step.repeatBlock.childSteps;
      if (
        !Number.isInteger(repetitions) ||
        repetitions <= 0 ||
        !children?.length
      ) {
        return null;
      }
      const repeated = estimateSteps(children, zones, sport, profile);
      if (repeated == null) return null;
      total += repeated.value * repetitions;
      fromPace ||= repeated.fromPace;
      continue;
    }

    if (!Number.isFinite(step.durationValue) || step.durationValue! <= 0) {
      return null;
    }
    const intensity = resolveStepIntensity(step.targets, zones, sport, profile);
    if (intensity == null) return null;

    let seconds: number;
    if (step.durationType === 'TIME') {
      seconds = step.durationValue!;
    } else if (step.durationType === 'DISTANCE') {
      // Metres over m/s: how long the athlete runs it at the asked pace, or
      // without one at the pace the line gives for its heart rate
      const speed =
        intensity.speed ??
        (sport && PACE_LOAD_SPORTS.has(sport)
          ? speedAtHeartRate(intensity.hr, profile)
          : null);
      if (speed == null) return null;
      seconds = step.durationValue! / speed;
      fromPace = true;
    } else {
      return null;
    }
    fromPace ||= intensity.fromPace;
    total += calculateTrimpFromAverage(
      intensity.hr,
      seconds,
      profile.hrMax,
      profile.hrRest,
      profile.gender,
    ).value;
  }

  return { value: total, fromPace };
}

/**
 * Deterministic planned-session TRIMP. HR-targeted steps are summed per
 * segment because the Banister intensity term is nonlinear; pace-targeted
 * steps first get the heart rate their pace brings (`heartRateAtSpeed`), and
 * distance steps with only a heart rate the pace it brings
 * (`speedAtHeartRate`). A structured workout must be completely understood
 * before it wins over the AI estimate and duration/RPE.
 */
export function estimatePlannedSessionTrimp(
  input: PlannedTrimpEstimationInput,
): PlannedTrimpEstimate | null {
  const { profile } = input;
  if (!hasUsableHeartRateProfile(profile)) return null;

  const steps = input.workout?.steps;
  if (steps?.length) {
    const estimate = estimateSteps(
      steps,
      input.zones ?? [],
      input.sport,
      profile,
    );
    if (estimate == null) return null;
    return {
      value: estimate.value,
      method: estimate.fromPace ? 'WORKOUT_PACE_TARGETS' : 'WORKOUT_HR_TARGETS',
    };
  }

  if (
    !Number.isFinite(input.goalRpe) ||
    input.goalRpe! < 0 ||
    input.goalRpe! > 1
  ) {
    return null;
  }
  const value = estimatePlannedTrimp(
    input.goalDuration,
    input.goalRpe,
    profile,
  );
  return value == null ? null : { value, method: 'DURATION_RPE' };
}

/**
 * TRIMP of a planned session, in the same unit as the load of activities, so
 * planned and actual loads add up. Used when the AI estimate is missing: the
 * session is assumed to be done at the heart rate its target RPE (0-1)
 * usually brings. Returns null without a duration.
 */
export function estimatePlannedTrimp(
  durationSeconds: number | null | undefined,
  rpe: number | null | undefined,
  { hrMax, hrRest, gender }: HeartRateProfile,
): number | null {
  if (!durationSeconds || durationSeconds <= 0 || hrMax <= hrRest) {
    return null;
  }
  const effort = Math.min(Math.max(rpe ?? PLANNED_LOAD_DEFAULT_RPE, 0), 1);
  const hrFraction = PLANNED_LOAD_HRR_BASE + PLANNED_LOAD_HRR_SLOPE * effort;
  const hr = hrRest + hrFraction * (hrMax - hrRest);
  return trimpAt(hr, durationSeconds / 60, hrMax, hrRest, gender);
}

export interface FitnessState {
  ctl: number;
  atl: number;
}

/**
 * One day of the Banister impulse-response model: fitness (CTL) and fatigue
 * (ATL) as exponential decays of daily load, with time constants of 42 and 7
 * days. Rest days must be fed too, with a load of 0, as they make both decay.
 */
export function advanceFitness(
  { ctl, atl }: FitnessState,
  load: number,
): FitnessState {
  return {
    ctl: EWMA_ALPHA_CTL * load + (1 - EWMA_ALPHA_CTL) * ctl,
    atl: EWMA_ALPHA_ATL * load + (1 - EWMA_ALPHA_ATL) * atl,
  };
}
