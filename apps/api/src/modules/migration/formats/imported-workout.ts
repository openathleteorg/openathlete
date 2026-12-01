import type { CreateWorkoutStepDto, SPORT_TYPE } from '@openathlete/shared';

/**
 * Something the source said that our workouts cannot hold exactly. It goes
 * in the import report, so that nothing is lost without the user knowing.
 */
export type ImportWarningCode =
  /** A ramp became a range from its low to its high value */
  | 'ramp_as_range'
  /** A target in the athlete's zones, kept as text: a library has no athlete */
  | 'zone_as_text'
  /** A repeat inside a repeat, written out as its steps */
  | 'nested_repeat_flattened'
  /** An element of the file we do not read */
  | 'unknown_element'
  /** An activity the source lists without a recorded file (entered by hand) */
  | 'activity_without_file'
  /** A row without the fields it needs */
  | 'row_skipped'
  /** A sport we have no match for: imported as Other */
  | 'unknown_sport'
  /** A metric we do not track: left out */
  | 'unknown_metric';

export interface ImportWarning {
  code: ImportWarningCode;
  /** The source's own words, for the report and for debugging a format */
  detail?: string;
}

/** A structured workout read from another platform's file */
export interface ImportedWorkout {
  name: string | null;
  description: string | null;
  sport: SPORT_TYPE | null;
  steps: CreateWorkoutStepDto[];
  warnings: ImportWarning[];
}

/** A file we could not read at all, as opposed to one read with warnings */
export class WorkoutFileError extends Error {
  constructor(
    readonly reason: 'not_this_format' | 'malformed' | 'empty',
    message: string,
  ) {
    super(message);
    this.name = 'WorkoutFileError';
  }
}
