import { type UploadedFile, contentHash, extensionOf } from '../archive';
import type { ActivityFormat, BundleActivity } from '../bundle';
import { parseFitWorkout } from './fit-workout.parser';
import { WorkoutFileError } from './imported-workout';

const FORMATS: Record<string, ActivityFormat> = {
  fit: 'FIT',
  gpx: 'GPX',
  tcx: 'TCX',
};

/** FIT, GPX or TCX by the file's extension, once `.gz` is removed */
export function activityFormatOf(path: string): ActivityFormat | null {
  return FORMATS[extensionOf(path)] ?? null;
}

/**
 * Whether a FIT file holds a structured workout rather than a recording.
 * Exports that mix both (TrainingPeaks, a folder of files) need to tell
 * them apart; account archives hold recordings only and skip this, which
 * would decode every file.
 */
export function isWorkoutFit(file: UploadedFile): boolean {
  try {
    parseFitWorkout(file.bytes);
    return true;
  } catch (error) {
    // A broken workout is still a workout: its reader reports it
    return !(
      error instanceof WorkoutFileError && error.reason === 'not_this_format'
    );
  }
}

/** A recorded file as the bundle lists it: where it is, not its bytes */
export function bundleActivity(
  file: UploadedFile,
  format: ActivityFormat,
  meta: Pick<BundleActivity, 'name' | 'description' | 'sport'> = {},
): BundleActivity {
  return {
    externalId: contentHash(file.bytes),
    path: file.path,
    format,
    ...meta,
  };
}
