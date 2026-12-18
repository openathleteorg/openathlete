import { SPORT_TYPE } from '@openathlete/shared';

import {
  type UploadedFile,
  baseName,
  contentHash,
  extensionOf,
} from '../archive';
import {
  type BundleFolder,
  type BundleTemplate,
  type MigrationBundle,
  emptyBundle,
} from '../bundle';
import {
  activityFormatOf,
  bundleActivity,
  isWorkoutFit,
} from '../formats/activity-files';
import { parseErgMrc } from '../formats/erg-mrc.parser';
import { parseFitWorkout } from '../formats/fit-workout.parser';
import {
  type ImportedWorkout,
  WorkoutFileError,
} from '../formats/imported-workout';
import {
  isPolarAccountData,
  isPolarSession,
  polarSessionMeta,
} from '../formats/polar-session';
import { parseZwo } from '../formats/zwo.parser';

export const WORKOUT_FILE_EXTENSIONS = ['zwo', 'fit', 'erg', 'mrc'];

/** What people put next to their files: notes, pictures, never training */
const DOCUMENT_EXTENSIONS = [
  'txt',
  'md',
  'rtf',
  'pdf',
  'doc',
  'docx',
  'html',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'heic',
  'webp',
];

/**
 * Files from any platform. Structured workouts go to the library, and the
 * folders of a zip become folders of the library, so a coach finds their
 * workouts where they kept them. Recorded activities (.fit, .gpx, .tcx, Polar Flow sessions) go
 * to the athlete's history.
 */
export function readWorkoutFiles(
  files: Iterable<UploadedFile>,
): MigrationBundle {
  const bundle = emptyBundle();
  const folders = new Map<string, BundleFolder>();

  for (const file of files) {
    if (isPolarSession(file.path)) {
      try {
        bundle.activities.push(
          bundleActivity(file, 'POLAR', polarSessionMeta(file.bytes)),
        );
      } catch {
        bundle.unreadable.push({ file: file.path, reason: 'parse_error' });
      }
      continue;
    }
    // Daily activity, sleep and settings: not training
    if (isPolarAccountData(file.path)) continue;
    const extension = extensionOf(file.path);
    const activityFormat = activityFormatOf(file.path);
    if (activityFormat && (activityFormat !== 'FIT' || !isWorkoutFit(file))) {
      bundle.activities.push(bundleActivity(file, activityFormat));
      continue;
    }
    if (DOCUMENT_EXTENSIONS.includes(extension)) continue;
    if (!WORKOUT_FILE_EXTENSIONS.includes(extension)) {
      bundle.unreadable.push({ file: file.path, reason: 'unsupported_type' });
      continue;
    }
    let workout: ImportedWorkout;
    try {
      workout = parseWorkoutFile(extension, file.bytes);
    } catch (error) {
      bundle.unreadable.push({
        file: file.path,
        reason:
          error instanceof WorkoutFileError ? error.reason : 'parse_error',
      });
      continue;
    }

    const folderExternalId = folderOf(file.path, folders);
    const template: BundleTemplate = {
      // The same file imported again is the same template
      externalId: contentHash(file.bytes),
      folderExternalId,
      name: (workout.name ?? baseName(file.path)).slice(0, 100),
      description: workout.description,
      sport: workout.sport ?? SPORT_TYPE.CYCLING,
      steps: workout.steps,
    };
    bundle.templates.push(template);
    bundle.warnings.push(
      ...workout.warnings.map((warning) => ({ ...warning, where: file.path })),
    );
  }

  bundle.folders.push(...folders.values());
  return bundle;
}

export function parseWorkoutFile(
  extension: string,
  bytes: Buffer,
): ImportedWorkout {
  switch (extension) {
    case 'zwo':
      return parseZwo(bytes.toString('utf8'));
    case 'erg':
    case 'mrc':
      return parseErgMrc(bytes.toString('utf8'));
    case 'fit':
      return parseFitWorkout(new Uint8Array(bytes));
    default:
      throw new WorkoutFileError('not_this_format', extension);
  }
}

/**
 * The folders between the upload and the file, created as needed: in
 * "export.zip/Threshold/Bike/sst.zwo", "Threshold" holds "Bike". A file
 * uploaded on its own, or at the root of a zip, goes to no folder.
 */
function folderOf(
  path: string,
  folders: Map<string, BundleFolder>,
): string | null {
  const parts = path.split('/');
  // The upload itself (a file or a zip name) and the file name are not folders
  const names = parts.slice(1, -1).filter((part) => !/\.zip$/i.test(part));
  let parent: string | null = null;
  for (let depth = 0; depth < names.length; depth++) {
    const key = `folder:${names.slice(0, depth + 1).join('/')}`;
    if (!folders.has(key)) {
      folders.set(key, {
        externalId: key,
        name: names[depth].slice(0, 100),
        parentExternalId: parent,
      });
    }
    parent = key;
  }
  return parent;
}
