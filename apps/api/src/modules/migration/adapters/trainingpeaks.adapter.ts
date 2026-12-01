import { MetricType, UserLanguage } from '@openathlete/database';
import { SPORT_TYPE } from '@openathlete/shared';

import { type UploadedFile, contentHash, extensionOf } from '../archive';
import {
  type BundleMetric,
  type BundleSession,
  type MigrationBundle,
  emptyBundle,
  mergeBundles,
} from '../bundle';
import { csvHeader, parseCsv } from '../csv';
import { WorkoutFileError } from '../formats/imported-workout';
import {
  WORKOUT_FILE_EXTENSIONS,
  parseWorkoutFile,
  readWorkoutFiles,
} from './workout-files.adapter';

/**
 * A TrainingPeaks export, as its "Export Data" page gives it (Settings, or
 * each athlete's settings for a coach), in 12-month slices:
 * - the workout summary CSV: one row per workout, planned and done, with
 *   the coach's and athlete's comments;
 * - the metrics CSV: one row per value (Timestamp, Type, Value);
 * - the zip of workout files: what the athlete's devices recorded, as they
 *   recorded it;
 * - structured workouts exported one by one (.zwo, .fit, .erg, .mrc).
 *
 * Written from TrainingPeaks' help pages and the columns public tools read,
 * without an export of our own: a file we do not recognise is listed as
 * unreadable, which puts the import in review rather than losing it.
 */
export function readTrainingPeaks(
  files: Iterable<UploadedFile>,
  language: UserLanguage = UserLanguage.EN,
): MigrationBundle {
  const bundle = emptyBundle();
  const workoutFiles: UploadedFile[] = [];

  for (const file of files) {
    const extension = extensionOf(file.path);
    if (extension === 'csv') {
      readCsv(file, bundle, language);
    } else if (WORKOUT_FILE_EXTENSIONS.includes(extension)) {
      if (extension === 'fit' && isActivityFit(file)) {
        // Recorded activities come back through the athlete's watch or
        // Strava, with their whole history; importing them twice would
        // only make duplicates
        bundle.warnings.push({
          code: 'activity_file_skipped',
          where: file.path,
        });
      } else {
        workoutFiles.push(file);
      }
    } else if (['gpx', 'tcx', 'pwx'].includes(extension)) {
      bundle.warnings.push({ code: 'activity_file_skipped', where: file.path });
    } else {
      bundle.unreadable.push({ file: file.path, reason: 'unsupported_type' });
    }
  }
  return mergeBundles([bundle, readWorkoutFiles(workoutFiles)]);
}

function isActivityFit(file: UploadedFile): boolean {
  try {
    parseWorkoutFile('fit', file.bytes);
    return false;
  } catch (error) {
    return (
      error instanceof WorkoutFileError && error.reason === 'not_this_format'
    );
  }
}

function readCsv(
  file: UploadedFile,
  bundle: MigrationBundle,
  language: UserLanguage,
) {
  const text = file.bytes.toString('utf8');
  const header = new Set(csvHeader(text));
  if (header.has('workoutday') && header.has('title')) {
    readWorkouts(file.path, parseCsv(text), bundle, COMMENT_LABELS[language]);
  } else if (
    header.has('timestamp') &&
    header.has('type') &&
    header.has('value')
  ) {
    readMetrics(file.path, parseCsv(text), bundle);
  } else {
    bundle.unreadable.push({ file: file.path, reason: 'unknown_csv' });
  }
}

/**
 * Planned workouts become planned sessions, past ones included: the
 * calendar keeps the plan next to what was done, which the athlete's
 * watch history brings back. Done-only rows are the watch's to bring.
 */
function readWorkouts(
  path: string,
  rows: Record<string, string>[],
  bundle: MigrationBundle,
  labels: { coach: string; athlete: string },
) {
  for (const [index, row] of rows.entries()) {
    const date = dateOf(row.workoutday);
    const type = row.workouttype?.trim() ?? '';
    if (!date) {
      bundle.warnings.push({
        code: 'row_skipped',
        where: `${path}:${index + 2}`,
      });
      continue;
    }
    if (/^day off$/i.test(type)) continue;

    const plannedDuration = hoursToSeconds(row.plannedduration);
    const plannedDistance = number(row.planneddistanceinmeters);
    const description = row.workoutdescription?.trim() ?? '';
    const planned = Boolean(plannedDuration || plannedDistance || description);
    if (!planned) continue;

    const sport = sportOf(type);
    if (!sport) {
      bundle.warnings.push({
        code: 'unknown_sport',
        where: `${path}:${index + 2}`,
        detail: type,
      });
    }
    const name = row.title?.trim() || type || 'Workout';
    const session: BundleSession = {
      // No id in the export: the row's content is its identity
      externalId: contentHash(
        [
          date,
          name,
          type,
          row.plannedduration,
          row.planneddistanceinmeters,
          description,
        ].join('|'),
      ),
      date,
      name,
      sport: sport ?? SPORT_TYPE.OTHER,
      description: joinParagraphs([
        description,
        labelled(labels.coach, row.coachcomments),
        labelled(labels.athlete, row.athletecomments),
      ]),
      steps: [],
      plannedDuration,
      plannedDistance,
    };
    bundle.sessions.push(session);
  }
}

/** The comments land in the session's description, under these words */
const COMMENT_LABELS: Record<UserLanguage, { coach: string; athlete: string }> =
  {
    FR: { coach: 'Coach', athlete: 'Athlète' },
    EN: { coach: 'Coach', athlete: 'Athlete' },
    IT: { coach: 'Coach', athlete: 'Atleta' },
    ES: { coach: 'Entrenador', athlete: 'Atleta' },
    PT_BR: { coach: 'Treinador', athlete: 'Atleta' },
    DE: { coach: 'Coach', athlete: 'Athlet' },
    PL: { coach: 'Trener', athlete: 'Zawodnik' },
    NL: { coach: 'Coach', athlete: 'Atleet' },
  };

/** TrainingPeaks' metric names, as the metrics CSV writes them */
const METRICS: Record<
  string,
  { type: MetricType; convert?: (v: number) => number }
> = {
  weight: { type: MetricType.WEIGHT },
  'weight (kg)': { type: MetricType.WEIGHT },
  'weight (lbs)': { type: MetricType.WEIGHT, convert: (v) => v * 0.45359237 },
  pulse: { type: MetricType.HR_REST },
  'resting heart rate': { type: MetricType.HR_REST },
  hrv: { type: MetricType.RMSSD },
  'sleep hours': { type: MetricType.SLEEP_DURATION },
  'time asleep': { type: MetricType.SLEEP_DURATION },
  'body fat': { type: MetricType.BODY_FAT },
  'body fat percentage': { type: MetricType.BODY_FAT },
  spo2: { type: MetricType.PULSE_OX_AVG },
};

function readMetrics(
  path: string,
  rows: Record<string, string>[],
  bundle: MigrationBundle,
) {
  const unknown = new Set<string>();
  const metrics = new Map<string, BundleMetric>();
  for (const row of rows) {
    const date = dateOf(row.timestamp);
    const name = row.type?.trim().toLowerCase() ?? '';
    const value = number(row.value);
    const metric = METRICS[name];
    if (!metric) {
      if (name) unknown.add(row.type.trim());
      continue;
    }
    if (!date || value === null) continue;
    // Several values a day: the last one, as the athlete's day ended
    metrics.set(`${metric.type}:${date}`, {
      type: metric.type,
      date,
      value: metric.convert ? metric.convert(value) : value,
    });
  }
  bundle.metrics.push(...metrics.values());
  for (const name of unknown) {
    bundle.warnings.push({ code: 'unknown_metric', where: path, detail: name });
  }
}

const SPORTS: Record<string, SPORT_TYPE> = {
  bike: SPORT_TYPE.CYCLING,
  'mtn bike': SPORT_TYPE.MOUNTAIN_BIKE_RIDE,
  run: SPORT_TYPE.RUNNING,
  swim: SPORT_TYPE.SWIMMING,
  strength: SPORT_TYPE.STRENGTH,
  'xc-ski': SPORT_TYPE.NORDIC_SKI,
  rowing: SPORT_TYPE.ROWING,
  walk: SPORT_TYPE.WALK,
  brick: SPORT_TYPE.TRIATHLON,
  other: SPORT_TYPE.OTHER,
  custom: SPORT_TYPE.OTHER,
};

function sportOf(type: string): SPORT_TYPE | null {
  return SPORTS[type.trim().toLowerCase()] ?? null;
}

/** "2026-11-30", "2026-11-30 07:12:00" or "11/30/2026" */
function dateOf(value: string | undefined): string | null {
  const text = value?.trim() ?? '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text);
  if (us) return `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  return null;
}

function number(value: string | undefined): number | null {
  if (value === undefined || value.trim() === '') return null;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

/** Durations come in decimal hours: 1.5 is 1 h 30 */
function hoursToSeconds(value: string | undefined): number | null {
  const hours = number(value);
  return hours && hours > 0 ? Math.round(hours * 3600) : null;
}

function labelled(label: string, text: string | undefined): string {
  return text?.trim() ? `${label}: ${text.trim()}` : '';
}

function joinParagraphs(parts: string[]): string | null {
  const text = parts.filter(Boolean).join('\n\n');
  return text || null;
}
