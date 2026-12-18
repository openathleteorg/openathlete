import { MigrationSource, UserLanguage } from '@openathlete/database';

import { type UploadedFile, expandFiles } from '../archive';
import type { MigrationBundle } from '../bundle';
import { readGarmin } from './garmin.adapter';
import { readStrava } from './strava.adapter';
import { readTrainingPeaks } from './trainingpeaks.adapter';

/**
 * Turns an upload into a bundle, by its source. A source without an adapter
 * of its own yet reads what any tool exports, workout and activity files
 * and plans in CSV, and lists the rest as unreadable: the maintainer is told and the import
 * waits.
 */
export function readMigration(
  source: MigrationSource,
  uploads: UploadedFile[],
  language: UserLanguage = UserLanguage.EN,
): MigrationBundle {
  switch (source) {
    case MigrationSource.TRAININGPEAKS:
      return readTrainingPeaks(expandFiles(uploads), language);
    case MigrationSource.STRAVA:
      return readStrava(expandFiles(uploads));
    case MigrationSource.GARMIN:
      return readGarmin(expandFiles(uploads));
    default:
      // Its CSVs too: TrainingPeaks' layout, made by hand for it, or a plan
      return readTrainingPeaks(expandFiles(uploads), language);
  }
}
