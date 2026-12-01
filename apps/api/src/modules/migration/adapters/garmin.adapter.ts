import type { UploadedFile } from '../archive';
import { type MigrationBundle, emptyBundle } from '../bundle';
import { activityFormatOf, bundleActivity } from '../formats/activity-files';

/**
 * A Garmin Connect data export (Account Management Center, Data
 * Management, Export Your Data): zips inside a zip, the recorded activities
 * among them as uploaded (DI_CONNECT/DI-Connect-Uploaded-Files).
 *
 * Written without an export of our own: the activity files come over, and
 * everything else (wellness, sleep, weight as JSON) is listed as unreadable,
 * which keeps the archive for a maintainer to add what is worth reading.
 */
export function readGarmin(files: Iterable<UploadedFile>): MigrationBundle {
  const bundle = emptyBundle();
  for (const file of files) {
    const format = activityFormatOf(file.path);
    if (format) {
      // An account archive holds recordings only: no workout to tell apart
      bundle.activities.push(bundleActivity(file, format));
    } else {
      bundle.unreadable.push({ file: file.path, reason: 'unsupported_type' });
    }
  }
  return bundle;
}
