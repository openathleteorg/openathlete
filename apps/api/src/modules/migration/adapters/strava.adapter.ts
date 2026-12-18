import { SportType } from '@openathlete/database';
import type { SPORT_TYPE } from '@openathlete/shared';

import { mapStravaSportType } from 'src/modules/core/helpers/strava';

import { type UploadedFile, extensionOf } from '../archive';
import { type MigrationBundle, emptyBundle } from '../bundle';
import { parseCsv } from '../csv';
import { activityFormatOf, bundleActivity } from '../formats/activity-files';

/** What activities.csv says of one recorded file */
interface StravaRow {
  name: string | null;
  description: string | null;
  sport: SPORT_TYPE | null;
}

/**
 * A Strava account archive ("Download or Delete Your Account", then
 * "Request your archive"): `activities.csv`, one row per activity with its
 * name, description and file, and `activities/` holding the files as they
 * were uploaded (.fit, .gpx, .tcx, often gzipped).
 *
 * Recordings uploaded on their own, out of their folder, come over too.
 * Only the recorded activities come over. The rest of the archive (profile,
 * photos, routes, clubs, gear) is left out on purpose; an archive with no
 * activity we recognise is listed as unreadable, which puts it in review.
 */
export function readStrava(files: Iterable<UploadedFile>): MigrationBundle {
  const bundle = emptyBundle();
  const rows = new Map<string, StravaRow>();
  const others: string[] = [];
  let withoutFile = 0;

  for (const file of files) {
    const key = activityKey(file.path);
    if (key) {
      const format = activityFormatOf(file.path);
      if (format) {
        bundle.activities.push(bundleActivity(file, format));
      } else {
        bundle.unreadable.push({ file: file.path, reason: 'unsupported_type' });
      }
    } else if (!file.path.includes('/') && activityFormatOf(file.path)) {
      // Uploaded on its own (unzipped archive, a file downloaded from
      // Strava): a recording, without the name activities.csv would give
      bundle.activities.push(
        bundleActivity(file, activityFormatOf(file.path)!),
      );
    } else if (fileName(file.path).toLowerCase() === 'activities.csv') {
      withoutFile += readActivitiesCsv(file, rows);
    } else {
      others.push(file.path);
    }
  }

  for (const activity of bundle.activities) {
    const row = rows.get(activityKey(activity.path)!);
    if (row) Object.assign(activity, row);
  }
  if (withoutFile > 0) {
    bundle.warnings.push({
      code: 'activity_without_file',
      detail: String(withoutFile),
      where: 'activities.csv',
    });
  }
  // Not the archive we know: what it holds is for a maintainer to read
  if (bundle.activities.length === 0 && rows.size === 0) {
    for (const path of others) {
      bundle.unreadable.push({ file: path, reason: 'unsupported_type' });
    }
  }
  return bundle;
}

/** Returns how many activities have no file: entered by hand on Strava */
function readActivitiesCsv(
  file: UploadedFile,
  rows: Map<string, StravaRow>,
): number {
  let withoutFile = 0;
  for (const row of parseCsv(file.bytes.toString('utf-8'))) {
    // The header follows the account's language; the file's column is
    // found by its values when it is not the English one
    const filename =
      row['filename'] ??
      Object.values(row).find((value) => activityKey(value) !== null);
    const key = filename ? activityKey(filename) : null;
    if (!key) {
      withoutFile++;
      continue;
    }
    rows.set(key, {
      name: row['activity name']?.trim().slice(0, 100) || null,
      description: row['activity description']?.trim() || null,
      sport: sportOf(row['activity type']),
    });
  }
  return withoutFile;
}

/**
 * "activities/123.fit" for any file of the activities folder, wherever the
 * archive sits in the upload and whether it was gzipped or not
 */
function activityKey(path: string): string | null {
  const match = /(?:^|\/)(activities\/[^/]+)$/.exec(
    path.trim().replace(/\.gz$/i, ''),
  );
  return match && extensionOf(match[1]) !== 'csv' ? match[1] : null;
}

/** "Virtual Ride" in the CSV is "VirtualRide" in Strava's API */
function sportOf(type: string | undefined): SPORT_TYPE | null {
  if (!type?.trim()) return null;
  const sport = mapStravaSportType(type.replace(/\s+/g, ''));
  return sport === SportType.OTHER ? null : (sport as unknown as SPORT_TYPE);
}

function fileName(path: string): string {
  return path.split('/').pop() ?? path;
}
