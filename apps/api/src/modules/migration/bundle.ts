import type { MetricType } from '@openathlete/database';
import {
  type CreateWorkoutStepDto,
  type SPORT_TYPE,
  calculateWorkoutDuration,
} from '@openathlete/shared';

import type { ImportWarning } from './formats/imported-workout';

/**
 * What an export holds, in our terms, whatever the platform. Each adapter
 * turns its export into one; the importer is the only code that writes it.
 *
 * Every item carries the source's id for it (`externalId`), or a hash of its
 * content when the source has none, so that importing the same export twice
 * creates nothing twice.
 */
export interface MigrationBundle {
  folders: BundleFolder[];
  templates: BundleTemplate[];
  /** Planned sessions of the athlete's calendar */
  sessions: BundleSession[];
  metrics: BundleMetric[];
  /**
   * Recorded activities. Only where they are: the importer reads each file
   * again when it imports, so that a large archive is never held in memory
   */
  activities: BundleActivity[];
  /** Warnings about the export as a whole, or a file of it */
  warnings: BundleWarning[];
  /** Files of the upload we could not read at all */
  unreadable: UnreadableFile[];
}

export interface BundleFolder {
  externalId: string;
  name: string;
  parentExternalId?: string | null;
}

export interface BundleTemplate {
  externalId: string;
  folderExternalId?: string | null;
  name: string;
  description?: string | null;
  sport: SPORT_TYPE;
  steps: CreateWorkoutStepDto[];
  /** Seconds, when the source states it */
  plannedDuration?: number | null;
  /** Meters */
  plannedDistance?: number | null;
}

export interface BundleSession {
  externalId: string;
  /** The athlete's local day, YYYY-MM-DD */
  date: string;
  /** Local HH:mm, when the source has a time */
  time?: string | null;
  name: string;
  description?: string | null;
  sport: SPORT_TYPE;
  steps: CreateWorkoutStepDto[];
  plannedDuration?: number | null;
  plannedDistance?: number | null;
}

export interface BundleMetric {
  type: MetricType;
  /** Local day, YYYY-MM-DD */
  date: string;
  value: number;
}

/** POLAR: a session of Polar Flow's export, read as the TCX it becomes */
export type ActivityFormat = 'FIT' | 'GPX' | 'TCX' | 'POLAR';

export interface BundleActivity {
  /** A hash of the file: the same file again is the same activity */
  externalId: string;
  /** The file's path in the upload, as `expandFiles` gives it */
  path: string;
  format: ActivityFormat;
  /** The name the source gave it; one is made from its sport otherwise */
  name?: string | null;
  description?: string | null;
  /** For GPX and TCX, which name few sports; a FIT file states its own */
  sport?: SPORT_TYPE | null;
}

export interface BundleWarning extends ImportWarning {
  /** The file or row it is about */
  where?: string;
}

export interface UnreadableFile {
  file: string;
  reason: string;
}

export function emptyBundle(): MigrationBundle {
  return {
    folders: [],
    templates: [],
    sessions: [],
    metrics: [],
    activities: [],
    warnings: [],
    unreadable: [],
  };
}

/** Merges what several files of one upload gave */
export function mergeBundles(bundles: MigrationBundle[]): MigrationBundle {
  const merged = emptyBundle();
  for (const bundle of bundles) {
    merged.folders.push(...bundle.folders);
    merged.templates.push(...bundle.templates);
    merged.sessions.push(...bundle.sessions);
    merged.metrics.push(...bundle.metrics);
    merged.activities.push(...bundle.activities);
    merged.warnings.push(...bundle.warnings);
    merged.unreadable.push(...bundle.unreadable);
  }
  return merged;
}

/**
 * The planned duration in seconds: the source's, else its workout's total, as
 * the session dialog does. Workout files (.zwo, .erg…) state none, and a
 * session without one counts for nothing in the week's planned time.
 */
export function plannedSeconds(
  item: Pick<BundleTemplate, 'plannedDuration' | 'steps' | 'sport'>,
): number | null {
  const seconds =
    item.plannedDuration ||
    calculateWorkoutDuration({ steps: item.steps }, {}, item.sport);
  return seconds ? Math.round(seconds) : null;
}
