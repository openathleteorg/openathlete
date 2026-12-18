import AdmZip from 'adm-zip';
import { unzipSync } from 'fflate';

import { MigrationSource } from '@openathlete/database';

import type { UploadedFile } from './archive';

/**
 * The platform an upload comes from, read from its names alone: the files
 * sent and the entries of the zips among them, nothing inflated. Null when
 * nothing gives it away (workout files, a zip of loose recordings).
 *
 * People pick the wrong tile, or drop their export without picking any:
 * the archive says what it is.
 */
export function detectSource(uploads: UploadedFile[]): MigrationSource | null {
  const names = uploads.flatMap((file) => [file.path, ...entryNames(file)]);
  const has = (pattern: RegExp) => names.some((name) => pattern.test(name));

  if (has(/(^|\/)DI_CONNECT\//)) return MigrationSource.GARMIN;
  // Each slice of a TrainingPeaks export is named after its kind
  if (has(/(^|\/)(WorkoutExport|WorkoutFileExport|MetricsExport)-[^/]*$/i)) {
    return MigrationSource.TRAININGPEAKS;
  }
  // Strava's archive, zipped or unzipped and sent loose
  if (
    has(/(^|\/)activities\.csv$/i) &&
    has(/(^|\/)(profile\.csv|activities\/[^/]+)$/i)
  ) {
    return MigrationSource.STRAVA;
  }
  return null;
}

function entryNames(file: UploadedFile): string[] {
  if (file.bytes.length < 4 || file.bytes.readUInt32LE(0) !== 0x04034b50) {
    return [];
  }
  try {
    return new AdmZip(file.bytes).getEntries().map((entry) => entry.entryName);
  } catch {
    try {
      const names: string[] = [];
      unzipSync(file.bytes, {
        filter: (entry) => {
          names.push(entry.name);
          return false;
        },
      });
      return names;
    } catch {
      return [];
    }
  }
}
