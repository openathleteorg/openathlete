import type { MetricType } from '@openathlete/database';
import type { CreateWorkoutStepDto, SPORT_TYPE } from '@openathlete/shared';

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
    merged.warnings.push(...bundle.warnings);
    merged.unreadable.push(...bundle.unreadable);
  }
  return merged;
}
