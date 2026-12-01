import { MigrationSource, UserLanguage } from '@openathlete/database';

import { type UploadedFile, expandFiles } from '../archive';
import type { MigrationBundle } from '../bundle';
import { readTrainingPeaks } from './trainingpeaks.adapter';
import { readWorkoutFiles } from './workout-files.adapter';

/**
 * Turns an upload into a bundle, by its source. A source without an adapter
 * of its own yet reads what any tool exports, the workout files, and lists
 * the rest as unreadable: the maintainer is told and the import waits.
 */
export function readMigration(
  source: MigrationSource,
  uploads: UploadedFile[],
  language: UserLanguage = UserLanguage.EN,
): MigrationBundle {
  switch (source) {
    case MigrationSource.TRAININGPEAKS:
      return readTrainingPeaks(expandFiles(uploads), language);
    default:
      return readWorkoutFiles(expandFiles(uploads));
  }
}
