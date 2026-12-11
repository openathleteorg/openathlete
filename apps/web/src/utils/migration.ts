import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';

import {
  MAX_MIGRATION_UPLOAD_BYTES,
  MAX_MIGRATION_UPLOAD_FILES,
  MIGRATION_SOURCE,
  MIGRATION_STATUS,
} from '@openathlete/shared';

/** What the import page shows for an import */
export type MigrationPhase =
  | 'analyzing'
  | 'preview'
  | 'importing'
  | 'done'
  | 'review'
  | 'failed'
  | 'undone';

export function migrationPhase(status: MIGRATION_STATUS): MigrationPhase {
  switch (status) {
    case MIGRATION_STATUS.PENDING:
    case MIGRATION_STATUS.ANALYZING:
      return 'analyzing';
    case MIGRATION_STATUS.READY:
      return 'preview';
    case MIGRATION_STATUS.IMPORTING:
      return 'importing';
    case MIGRATION_STATUS.DONE:
      return 'done';
    case MIGRATION_STATUS.NEEDS_REVIEW:
      return 'review';
    case MIGRATION_STATUS.FAILED:
      return 'failed';
    case MIGRATION_STATUS.UNDONE:
      return 'undone';
  }
}

/** The server is working on it: the page asks again until it is done */
export function isMigrationRunning(status: MIGRATION_STATUS): boolean {
  const phase = migrationPhase(status);
  return phase === 'analyzing' || phase === 'importing';
}

/** Time between two reads of a running import */
export const MIGRATION_POLL_MS = 3000;

/** The platforms offered, in the order shown */
export type MigrationChoice =
  | MIGRATION_SOURCE.TRAININGPEAKS
  | MIGRATION_SOURCE.INTERVALS_ICU
  | MIGRATION_SOURCE.STRAVA
  | MIGRATION_SOURCE.GARMIN
  | MIGRATION_SOURCE.FILES
  | 'OTHER';

export const MIGRATION_CHOICES: MigrationChoice[] = [
  MIGRATION_SOURCE.TRAININGPEAKS,
  MIGRATION_SOURCE.INTERVALS_ICU,
  MIGRATION_SOURCE.STRAVA,
  MIGRATION_SOURCE.GARMIN,
  MIGRATION_SOURCE.FILES,
  'OTHER',
];

/** intervals.icu is read through its API: a key, no file */
export const migrationTakesApiKey = (source: MIGRATION_SOURCE) =>
  source === MIGRATION_SOURCE.INTERVALS_ICU;

export function migrationSourceLabel(source: MIGRATION_SOURCE): string {
  switch (source) {
    case MIGRATION_SOURCE.TRAININGPEAKS:
      return 'TrainingPeaks';
    case MIGRATION_SOURCE.INTERVALS_ICU:
      return 'intervals.icu';
    case MIGRATION_SOURCE.NOLIO:
      return 'Nolio';
    case MIGRATION_SOURCE.GARMIN:
      return 'Garmin Connect';
    case MIGRATION_SOURCE.STRAVA:
      return 'Strava';
    case MIGRATION_SOURCE.FILES:
      return m.migration_source_files();
    case MIGRATION_SOURCE.OTHER:
      return m.migration_source_other();
  }
}

/**
 * Kinds of file the importer reads; zips may hold any of the others, and
 * activity files often come gzipped (.fit.gz, .gpx.gz)
 */
export const MIGRATION_FILE_EXTENSIONS = [
  '.zip',
  '.zwo',
  '.fit',
  '.gpx',
  '.tcx',
  '.gz',
  '.erg',
  '.mrc',
  '.csv',
] as const;

export type MigrationFilesProblem =
  | { kind: 'none' }
  | { kind: 'too_many'; max: number }
  | { kind: 'too_large'; maxMb: number }
  | { kind: 'unsupported'; name: string };

/**
 * Checked before uploading, so that a user on a slow connection does not
 * wait for hundreds of MB to be refused
 */
export function checkMigrationFiles(
  files: Pick<File, 'name' | 'size'>[],
  /** Handed to the team, who reads any kind of file */
  anyType = false,
): MigrationFilesProblem | null {
  if (files.length === 0) return { kind: 'none' };
  if (files.length > MAX_MIGRATION_UPLOAD_FILES) {
    return { kind: 'too_many', max: MAX_MIGRATION_UPLOAD_FILES };
  }
  const unsupported = files.find(
    (file) =>
      !anyType &&
      !MIGRATION_FILE_EXTENSIONS.some((extension) =>
        file.name.toLowerCase().endsWith(extension),
      ),
  );
  if (unsupported) return { kind: 'unsupported', name: unsupported.name };
  const bytes = files.reduce((sum, file) => sum + file.size, 0);
  if (bytes > MAX_MIGRATION_UPLOAD_BYTES) {
    return {
      kind: 'too_large',
      maxMb: Math.round(MAX_MIGRATION_UPLOAD_BYTES / 1024 / 1024),
    };
  }
  return null;
}

export function migrationFilesProblemLabel(
  problem: MigrationFilesProblem,
): string {
  switch (problem.kind) {
    case 'none':
      return m.migration_files_none();
    case 'too_many':
      return m.migration_files_too_many({ max: problem.max });
    case 'too_large':
      return m.migration_files_too_large({ max: problem.maxMb });
    case 'unsupported':
      return m.migration_files_unsupported({ name: problem.name });
  }
}

/** A warning group of the preview or report, in plain words */
export function migrationWarningLabel(code: string): string {
  switch (code) {
    case 'ramp_as_range':
      return m.migration_warning_ramp_as_range();
    case 'zone_as_text':
      return m.migration_warning_zone_as_text();
    case 'nested_repeat_flattened':
      return m.migration_warning_nested_repeat_flattened();
    case 'unknown_element':
      return m.migration_warning_unknown_element();
    case 'activity_file_skipped':
      return m.migration_warning_activity_file_skipped();
    case 'activity_without_file':
      return m.migration_warning_activity_without_file();
    case 'row_skipped':
      return m.migration_warning_row_skipped();
    case 'unknown_sport':
      return m.migration_warning_unknown_sport();
    case 'unknown_metric':
      return m.migration_warning_unknown_metric();
    default:
      // A code added on the server before the app knows it
      return m.migration_warning_other();
  }
}

/** Why a file of the export could not be read */
export function migrationUnreadableLabel(reason: string): string {
  switch (reason) {
    case 'unsupported_type':
      return m.migration_unreadable_unsupported_type();
    case 'not_this_format':
      return m.migration_unreadable_not_this_format();
    case 'malformed':
    case 'parse_error':
      return m.migration_unreadable_malformed();
    case 'empty':
      return m.migration_unreadable_empty();
    case 'unknown_csv':
      return m.migration_unreadable_unknown_csv();
    case 'not_an_activity':
      return m.migration_unreadable_not_an_activity();
    default:
      return m.migration_unreadable_other();
  }
}

/** The status of an import, in a few words */
export function migrationStatusLabel(status: MIGRATION_STATUS): string {
  switch (migrationPhase(status)) {
    case 'analyzing':
      return m.migration_status_analyzing();
    case 'preview':
      return m.migration_status_ready();
    case 'importing':
      return m.migration_status_importing();
    case 'done':
      return m.migration_status_done();
    case 'review':
      return m.migration_status_review();
    case 'failed':
      return m.migration_status_failed();
    case 'undone':
      return m.migration_status_undone();
  }
}

/** When an import was sent */
export const formatImportDate = (date: Date) =>
  new Intl.DateTimeFormat(getLocale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(date));
