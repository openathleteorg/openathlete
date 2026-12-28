import { MetricType } from '@openathlete/database';
import {
  type CreateWorkoutStepDto,
  type CreateWorkoutStepTarget,
  METRIC_TYPE,
  SPORT_TYPE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import { mapStravaSportType } from 'src/modules/core/helpers/strava';

import {
  type BundleMetric,
  type BundleWarning,
  type MigrationBundle,
  emptyBundle,
} from '../bundle';

/**
 * What the intervals.icu API returns, as far as we read it. Fields are
 * optional: an athlete's data is sparse, and the API adds fields over time.
 */
export interface IntervalsIcuExport {
  athlete: {
    timezone?: string | null;
    sportSettings?: IntervalsSportSettings[];
  };
  folders: IntervalsFolder[];
  events: IntervalsEvent[];
  wellness: IntervalsWellness[];
  /** Today in the athlete's time zone, for the thresholds read now */
  today: string;
}

interface IntervalsSportSettings {
  types?: string[];
  ftp?: number | null;
  lthr?: number | null;
  max_hr?: number | null;
  /** m/s */
  threshold_pace?: number | null;
}

interface IntervalsFolder {
  id: number;
  name: string;
  type?: string;
  children?: IntervalsWorkout[] | null;
}

interface IntervalsWorkout {
  id: number;
  name?: string | null;
  type?: string | null;
  description?: string | null;
  moving_time?: number | null;
  distance?: number | null;
  workout_doc?: WorkoutDoc | null;
}

interface IntervalsEvent extends IntervalsWorkout {
  category?: string;
  start_date_local?: string;
}

interface IntervalsWellness {
  id: string;
  weight?: number | null;
  restingHR?: number | null;
  hrv?: number | null;
  hrvSDNN?: number | null;
  sleepSecs?: number | null;
  sleepScore?: number | null;
  bodyFat?: number | null;
  spO2?: number | null;
  respiration?: number | null;
  steps?: number | null;
}

/** intervals.icu's structured workout, as its API returns it */
interface WorkoutDoc {
  steps?: DocStep[];
}

interface DocStep {
  duration?: number;
  distance?: number;
  reps?: number;
  steps?: DocStep[];
  text?: string;
  warmup?: boolean;
  cooldown?: boolean;
  ramp?: boolean;
  freeride?: boolean;
  maxeffort?: boolean;
  power?: DocTarget;
  hr?: DocTarget;
  pace?: DocTarget;
  cadence?: DocTarget;
}

interface DocTarget {
  units?: string;
  value?: number;
  start?: number;
  end?: number;
}

/**
 * The athlete's intervals.icu: library (folders and their workouts),
 * planned workouts of the calendar, wellness, and today's thresholds.
 */
export function readIntervalsIcu(data: IntervalsIcuExport): MigrationBundle {
  const bundle = emptyBundle();

  for (const folder of data.folders) {
    // Plans are folders of workouts placed by day: their workouts join the
    // library, under the plan's name
    const folderId = `folder:${folder.id}`;
    bundle.folders.push({
      externalId: folderId,
      name: folder.name.slice(0, 100),
    });
    for (const workout of folder.children ?? []) {
      const where = `${folder.name}/${workout.name ?? workout.id}`;
      bundle.templates.push({
        externalId: `workout:${workout.id}`,
        folderExternalId: folderId,
        name: (workout.name || 'Workout').slice(0, 100),
        description: workout.description ?? null,
        sport: sportOf(workout.type),
        steps: convertDoc(workout.workout_doc, bundle.warnings, where),
        plannedDuration: workout.moving_time ?? null,
        plannedDistance: positive(workout.distance),
      });
    }
  }

  for (const event of data.events) {
    if (event.category !== 'WORKOUT' || !event.start_date_local) continue;
    const [date, clock] = event.start_date_local.split('T');
    const time = clock?.slice(0, 5);
    bundle.sessions.push({
      externalId: `event:${event.id}`,
      date,
      // Midnight is how intervals.icu writes "no time"
      time: time && time !== '00:00' ? time : null,
      name: (event.name || 'Workout').slice(0, 100),
      description: event.description ?? null,
      sport: sportOf(event.type),
      steps: convertDoc(
        event.workout_doc,
        bundle.warnings,
        `${date} ${event.name ?? ''}`,
      ),
      plannedDuration: event.moving_time ?? null,
      plannedDistance: positive(event.distance),
    });
  }

  bundle.metrics.push(...wellnessMetrics(data.wellness));
  bundle.metrics.push(
    ...thresholds(data.athlete.sportSettings ?? [], data.today),
  );
  return bundle;
}

function sportOf(type: string | null | undefined): SPORT_TYPE {
  if (!type) return SPORT_TYPE.OTHER;
  if (type === 'OpenWaterSwim') return SPORT_TYPE.SWIMMING;
  return mapStravaSportType(type) as unknown as SPORT_TYPE;
}

function positive(value: number | null | undefined): number | null {
  return value && value > 0 ? value : null;
}

const WELLNESS: [keyof IntervalsWellness, MetricType, (v: number) => number][] =
  [
    ['weight', MetricType.WEIGHT, (v) => v],
    ['restingHR', MetricType.HR_REST, (v) => v],
    ['hrv', MetricType.RMSSD, (v) => v],
    ['hrvSDNN', MetricType.SNAPSHOT_SDNN, (v) => v],
    [
      'sleepSecs',
      MetricType.SLEEP_DURATION,
      (v) => Math.round((v / 3600) * 100) / 100,
    ],
    ['sleepScore', MetricType.SLEEP_SCORE, (v) => v],
    ['bodyFat', MetricType.BODY_FAT, (v) => v],
    ['spO2', MetricType.PULSE_OX_AVG, (v) => v],
    ['respiration', MetricType.RESPIRATION_RATE_AVG, (v) => v],
    ['steps', MetricType.DAILY_STEPS, (v) => v],
  ];

function wellnessMetrics(days: IntervalsWellness[]): BundleMetric[] {
  const metrics: BundleMetric[] = [];
  for (const day of days) {
    for (const [field, type, convert] of WELLNESS) {
      const value = day[field];
      if (typeof value === 'number' && value > 0) {
        metrics.push({ type, date: day.id, value: convert(value) });
      }
    }
  }
  return metrics;
}

/** The athlete's thresholds as intervals.icu has them today */
function thresholds(
  settings: IntervalsSportSettings[],
  today: string,
): BundleMetric[] {
  const found = new Map<MetricType, number>();
  const set = (type: MetricType, value: number | null | undefined) => {
    if (value && value > 0 && !found.has(type)) found.set(type, value);
  };
  for (const sport of settings) {
    const types = sport.types ?? [];
    if (types.includes('Ride')) set(MetricType.FTP_CYCLING, sport.ftp);
    if (types.includes('Run')) {
      set(MetricType.FTP_RUNNING, sport.ftp);
      // m/s, stored in km/h like VMA
      if (sport.threshold_pace) {
        set(
          MetricType.PACE_THRESHOLD,
          Math.round(sport.threshold_pace * 3.6 * 100) / 100,
        );
      }
    }
    if (types.includes('Run') || types.includes('Ride')) {
      set(MetricType.HR_THRESHOLD, sport.lthr);
      set(MetricType.HR_MAX, sport.max_hr);
    }
  }
  return [...found].map(([type, value]) => ({ type, date: today, value }));
}

/**
 * intervals.icu's structured steps into ours. Repeats inside repeats are
 * written out (we hold one level), ramps become ranges, zones the athlete's
 * own stay as words: the original text is kept in the description anyway.
 */
export function convertDoc(
  doc: WorkoutDoc | null | undefined,
  warnings: BundleWarning[],
  where: string,
): CreateWorkoutStepDto[] {
  return (doc?.steps ?? []).flatMap((step) =>
    convertStep(step, warnings, where, false),
  );
}

function convertStep(
  step: DocStep,
  warnings: BundleWarning[],
  where: string,
  inRepeat: boolean,
): CreateWorkoutStepDto[] {
  if (step.steps?.length) {
    const reps = Math.min(Math.max(Math.round(step.reps ?? 1), 1), 99);
    if (inRepeat) {
      warnings.push({ code: 'nested_repeat_flattened', where });
      const inner = step.steps.flatMap((child) =>
        convertStep(child, warnings, where, true),
      );
      return Array.from({ length: reps }, () => inner).flat();
    }
    return [
      {
        stepType: WORKOUT_STEP_TYPE.REPEAT,
        name: step.text?.trim() || null,
        targets: [],
        repeatBlock: {
          repetitions: reps,
          childSteps: step.steps.flatMap((child) =>
            convertStep(child, warnings, where, true),
          ),
        },
      },
    ];
  }

  const notes: string[] = [];
  const targets = [
    target(step.power, 'power', notes, warnings, where, !!step.ramp),
    target(step.hr, 'hr', notes, warnings, where, !!step.ramp),
    target(step.pace, 'pace', notes, warnings, where, !!step.ramp),
    step.cadence?.value
      ? {
          targetType: WORKOUT_TARGET_TYPE.CADENCE,
          targetValue: step.cadence.value,
        }
      : null,
  ].filter((t): t is CreateWorkoutStepTarget => t !== null);
  if (step.maxeffort) notes.push('Max effort');
  if (step.text?.trim()) notes.push(step.text.trim());

  return [
    {
      stepType: step.warmup
        ? WORKOUT_STEP_TYPE.WARMUP
        : step.cooldown
          ? WORKOUT_STEP_TYPE.COOLDOWN
          : step.freeride
            ? WORKOUT_STEP_TYPE.FREE
            : inRepeat
              ? isEasy(step)
                ? WORKOUT_STEP_TYPE.INTERVAL_REST
                : WORKOUT_STEP_TYPE.INTERVAL_ACTIVE
              : WORKOUT_STEP_TYPE.STEADY,
      name: null,
      ...(step.duration
        ? {
            durationType: WORKOUT_DURATION_TYPE.TIME,
            durationValue: step.duration,
          }
        : step.distance
          ? {
              durationType: WORKOUT_DURATION_TYPE.DISTANCE,
              durationValue: step.distance,
            }
          : {
              durationType: WORKOUT_DURATION_TYPE.LAP_BUTTON,
              durationValue: null,
            }),
      notes: notes.length ? notes.join('\n') : null,
      targets,
    },
  ];
}

/** In a repeat, a step under 75 % of its reference is the recovery */
function isEasy(step: DocStep): boolean {
  const doc = step.power ?? step.hr ?? step.pace;
  const share = doc?.value ?? doc?.start;
  return !!doc?.units?.startsWith('%') && share !== undefined && share < 75;
}

const PERCENT_UNITS: Record<string, [WORKOUT_TARGET_TYPE, METRIC_TYPE]> = {
  '%ftp': [WORKOUT_TARGET_TYPE.POWER, METRIC_TYPE.FTP_CYCLING],
  '%cp': [WORKOUT_TARGET_TYPE.POWER, METRIC_TYPE.CRITICAL_POWER_CYCLING],
  '%hr': [WORKOUT_TARGET_TYPE.HEARTRATE, METRIC_TYPE.HR_MAX],
  '%lthr': [WORKOUT_TARGET_TYPE.HEARTRATE, METRIC_TYPE.HR_THRESHOLD],
  '%pace': [WORKOUT_TARGET_TYPE.PACE, METRIC_TYPE.PACE_THRESHOLD],
};

const ABSOLUTE_UNITS: Record<string, WORKOUT_TARGET_TYPE> = {
  w: WORKOUT_TARGET_TYPE.POWER,
  bpm: WORKOUT_TARGET_TYPE.HEARTRATE,
};

const ZONE_UNITS: Record<string, string> = {
  power_zone: 'Power',
  hr_zone: 'HR',
  pace_zone: 'Pace',
};

function target(
  doc: DocTarget | undefined,
  kind: string,
  notes: string[],
  warnings: BundleWarning[],
  where: string,
  ramp: boolean,
): CreateWorkoutStepTarget | null {
  if (!doc?.units) return null;
  const low = doc.value ?? doc.start;
  const high = doc.value ?? doc.end;
  if (low === undefined || high === undefined) return null;
  if (ramp && low !== high) {
    warnings.push({
      code: 'ramp_as_range',
      where,
      detail: `${kind} ${low}-${high}`,
    });
  }

  const zone = ZONE_UNITS[doc.units];
  if (zone) {
    notes.push(`Z${low}${high !== low ? `-Z${high}` : ''} ${zone}`);
    warnings.push({ code: 'zone_as_text', where, detail: `${zone} ${low}` });
    return null;
  }
  const percent = PERCENT_UNITS[doc.units];
  if (percent) {
    return range(percent[0], low / 100, high / 100, percent[1], 1000);
  }
  const absolute = ABSOLUTE_UNITS[doc.units];
  if (absolute) return range(absolute, low, high, null, 1);

  // An absolute pace is seconds over a distance ("secs/km"): stored as a
  // speed, as every pace target, so each athlete reads it in their own unit
  const metres = paceMetres(doc.units);
  if (metres && low > 0 && high > 0) {
    return range(
      WORKOUT_TARGET_TYPE.PACE,
      metres / low,
      metres / high,
      null,
      1000,
    );
  }

  // Anything newer: words, so nothing is lost
  notes.push(`${low}${high !== low ? `-${high}` : ''} ${doc.units}`);
  warnings.push({
    code: 'unknown_element',
    where,
    detail: `${kind} ${doc.units}`,
  });
  return null;
}

const PACE_UNIT = /^secs\/(\d+)?(km|mi|m|y)$/;
const PACE_UNIT_METRES = { km: 1000, mi: 1609.344, m: 1, y: 0.9144 };

/** The distance a pace unit counts its seconds over: 1000 for "secs/km" */
function paceMetres(units: string): number | null {
  const match = PACE_UNIT.exec(units);
  if (!match) return null;
  const unit = match[2] as keyof typeof PACE_UNIT_METRES;
  return Number(match[1] ?? 1) * PACE_UNIT_METRES[unit] || null;
}

function range(
  targetType: WORKOUT_TARGET_TYPE,
  low: number,
  high: number,
  metricType: METRIC_TYPE | null,
  precision: number,
): CreateWorkoutStepTarget {
  const min = Math.round(Math.min(low, high) * precision) / precision;
  const max = Math.round(Math.max(low, high) * precision) / precision;
  return min === max
    ? { targetType, targetValue: min, metricType }
    : { targetType, targetMin: min, targetMax: max, metricType };
}
