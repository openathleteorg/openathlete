import { Decoder, Profile, Stream } from '@garmin/fitsdk';

import {
  type CreateWorkoutStepDto,
  type CreateWorkoutStepTarget,
  METRIC_TYPE,
  SPORT_TYPE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import { fitSport } from '../../core/helpers/manual-fit-import';
import { FIT_FILE_TYPE, fitFileType } from './fit-file-type';
import {
  type ImportWarning,
  type ImportedWorkout,
  WorkoutFileError,
} from './imported-workout';

/**
 * Reads a workout FIT file (file type "workout"): what TrainingPeaks exports
 * for heart rate and pace sessions, and what intervals.icu, Final Surge and
 * Garmin devices write.
 *
 * Units follow the FIT profile: heart rate targets up to 100 are % of max HR
 * and above are bpm + 100, power up to 1000 is % of FTP and above is watts
 * + 1000, speed is m/s. A repeat step comes after the steps it repeats and
 * names the first of them.
 */
export function parseFitWorkout(bytes: Uint8Array): ImportedWorkout {
  // A recording can name the workout it followed (Wahoo does) without its
  // steps: it is an activity, not an empty workout
  if (fitFileType(bytes) === FIT_FILE_TYPE.ACTIVITY) {
    throw new WorkoutFileError('not_this_format', 'A recorded activity');
  }
  const stream = Stream.fromByteArray(Array.from(bytes));
  const decoder = new Decoder(stream);
  if (!decoder.isFIT()) {
    throw new WorkoutFileError('not_this_format', 'Not a FIT file');
  }
  const { messages, errors } = decoder.read({
    applyScaleAndOffset: true,
    expandSubFields: true,
    expandComponents: true,
    convertTypesToStrings: true,
    convertDateTimesToDates: true,
  });
  const fitSteps = (messages?.workoutStepMesgs ?? []) as FitStep[];
  const workout = (messages?.workoutMesgs as FitWorkout[] | undefined)?.[0];
  if (!workout && fitSteps.length === 0) {
    throw new WorkoutFileError(
      'not_this_format',
      errors?.length ? 'Unreadable FIT file' : 'A FIT file with no workout',
    );
  }

  const sport = workoutSport(workout);
  const warnings: ImportWarning[] = [];
  const ordered = [...fitSteps].sort(
    (a, b) => (a.messageIndex ?? 0) - (b.messageIndex ?? 0),
  );
  const steps = buildSteps(ordered, sport, warnings);
  if (steps.length === 0) {
    throw new WorkoutFileError('empty', 'The workout has no steps');
  }

  return {
    name: workout?.wktName?.trim() || null,
    description: workout?.wktDescription?.trim() || null,
    sport,
    steps,
    warnings,
  };
}

interface FitWorkout {
  wktName?: string;
  wktDescription?: string;
  sport?: string | number;
  subSport?: string | number;
}

interface FitStep {
  messageIndex?: number;
  wktStepName?: string;
  notes?: string;
  durationType?: string;
  durationTime?: number;
  durationDistance?: number;
  durationHr?: number;
  durationCalories?: number;
  durationReps?: number;
  durationStep?: number;
  repeatSteps?: number;
  targetType?: string;
  targetValue?: number;
  customTargetValueLow?: number;
  customTargetValueHigh?: number;
  customTargetSpeedLow?: number;
  customTargetSpeedHigh?: number;
  customTargetCadenceLow?: number;
  customTargetCadenceHigh?: number;
  secondaryTargetType?: string;
  secondaryTargetValue?: number;
  secondaryCustomTargetValueLow?: number;
  secondaryCustomTargetValueHigh?: number;
  secondaryCustomTargetSpeedLow?: number;
  secondaryCustomTargetSpeedHigh?: number;
  exerciseWeight?: number;
  intensity?: string;
}

function workoutSport(workout: FitWorkout | undefined): SPORT_TYPE | null {
  if (workout?.sport === undefined) return null;
  const sport = enumNumber('sport', workout.sport);
  const subSport = enumNumber('subSport', workout.subSport);
  if (sport === 0) return null; // generic
  return fitSport(sport, subSport);
}

/** convertTypesToStrings gives names; our sport mapping reads numbers */
function enumNumber(type: string, value: unknown): number | undefined {
  if (typeof value === 'number') return value;
  const names = (Profile.types as Record<string, Record<string, string>>)[type];
  const entry = Object.entries(names ?? {}).find(([, name]) => name === value);
  return entry ? Number(entry[0]) : undefined;
}

/**
 * Turns the flat FIT list into our steps, folding each repeat step and the
 * steps it repeats into a repeat block. A repeat inside a repeat cannot be
 * held (one level only): its steps are written out as many times as asked.
 */
function buildSteps(
  fitSteps: FitStep[],
  sport: SPORT_TYPE | null,
  warnings: ImportWarning[],
): CreateWorkoutStepDto[] {
  // Each entry remembers the FIT index it started at, for repeats to find
  const built: { index: number; step: CreateWorkoutStepDto }[] = [];
  fitSteps.forEach((fitStep, position) => {
    const index = fitStep.messageIndex ?? position;
    if (fitStep.durationType === 'repeatUntilStepsCmplt') {
      const from = fitStep.durationStep ?? 0;
      const times = Math.min(
        Math.max(Math.round(fitStep.repeatSteps ?? 1), 1),
        99,
      );
      const start = built.findIndex((entry) => entry.index >= from);
      if (start < 0) return;
      const repeated = built.splice(start).map((entry) => entry.step);
      const children = repeated.flatMap((child) => {
        if (!child.repeatBlock) return [child];
        warnings.push({ code: 'nested_repeat_flattened' });
        return Array.from(
          { length: child.repeatBlock.repetitions },
          () => child.repeatBlock!.childSteps,
        ).flat();
      });
      built.push({
        index: repeated.length ? from : index,
        step: {
          stepType: WORKOUT_STEP_TYPE.REPEAT,
          targets: [],
          repeatBlock: {
            repetitions: times,
            childSteps: children.map((child) => ({
              ...child,
              stepType:
                child.stepType === WORKOUT_STEP_TYPE.STEADY
                  ? WORKOUT_STEP_TYPE.INTERVAL_ACTIVE
                  : child.stepType,
            })),
          },
        },
      });
      return;
    }
    if (fitStep.durationType?.startsWith('repeatUntil')) {
      // Repeats until a time, a distance or a heart rate: not a count
      warnings.push({ code: 'unknown_element', detail: fitStep.durationType });
      return;
    }
    built.push({ index, step: readStep(fitStep, sport, warnings) });
  });
  return built.map((entry) => entry.step);
}

function readStep(
  fitStep: FitStep,
  sport: SPORT_TYPE | null,
  warnings: ImportWarning[],
): CreateWorkoutStepDto {
  const notes: string[] = [];
  const target = readTarget(fitStep, sport, notes, warnings);
  const targets = target ? [target] : [];
  if (fitStep.secondaryTargetType && fitStep.secondaryTargetType !== 'open') {
    const secondary = readTarget(
      {
        targetType: fitStep.secondaryTargetType,
        targetValue: fitStep.secondaryTargetValue,
        customTargetValueLow: fitStep.secondaryCustomTargetValueLow,
        customTargetValueHigh: fitStep.secondaryCustomTargetValueHigh,
        customTargetSpeedLow: fitStep.secondaryCustomTargetSpeedLow,
        customTargetSpeedHigh: fitStep.secondaryCustomTargetSpeedHigh,
      },
      sport,
      notes,
      warnings,
    );
    if (secondary) targets.push(secondary);
  }
  // The FIT profile always stores kilograms, even for a pound display unit.
  if (fitStep.exerciseWeight != null && fitStep.exerciseWeight > 0) {
    targets.push({
      targetType: WORKOUT_TARGET_TYPE.WEIGHT,
      targetValue: fitStep.exerciseWeight,
    });
  }
  if (fitStep.notes?.trim()) notes.push(fitStep.notes.trim());
  return {
    stepType: stepType(fitStep.intensity),
    name: fitStep.wktStepName?.trim() || null,
    ...readDuration(fitStep, notes, warnings),
    notes: notes.length ? notes.join('\n') : null,
    targets,
  };
}

function stepType(intensity: string | undefined): WORKOUT_STEP_TYPE {
  switch (intensity) {
    case 'warmup':
      return WORKOUT_STEP_TYPE.WARMUP;
    case 'cooldown':
      return WORKOUT_STEP_TYPE.COOLDOWN;
    case 'rest':
    case 'recovery':
      return WORKOUT_STEP_TYPE.INTERVAL_REST;
    case 'interval':
      return WORKOUT_STEP_TYPE.INTERVAL_ACTIVE;
    default:
      return WORKOUT_STEP_TYPE.STEADY;
  }
}

function readDuration(
  fitStep: FitStep,
  notes: string[],
  warnings: ImportWarning[],
): Pick<CreateWorkoutStepDto, 'durationType' | 'durationValue'> {
  switch (fitStep.durationType) {
    case 'time':
    case 'timeOnly':
      return timed(WORKOUT_DURATION_TYPE.TIME, fitStep.durationTime);
    case 'distance':
      return timed(WORKOUT_DURATION_TYPE.DISTANCE, fitStep.durationDistance);
    case 'calories':
      return timed(WORKOUT_DURATION_TYPE.CALORIES, fitStep.durationCalories);
    case 'reps':
      return timed(WORKOUT_DURATION_TYPE.REPS, fitStep.durationReps);
    case 'hrLessThan':
      return timed(
        WORKOUT_DURATION_TYPE.HR_BELOW,
        workoutHrBpm(fitStep.durationHr),
      );
    case 'hrGreaterThan':
      return timed(
        WORKOUT_DURATION_TYPE.HR_ABOVE,
        workoutHrBpm(fitStep.durationHr),
      );
    case 'open':
    case undefined:
      return {
        durationType: WORKOUT_DURATION_TYPE.LAP_BUTTON,
        durationValue: null,
      };
    default:
      // Until a power, a TSS: kept as text, the step ends on the lap button
      notes.push(`Until: ${fitStep.durationType}`);
      warnings.push({ code: 'unknown_element', detail: fitStep.durationType });
      return {
        durationType: WORKOUT_DURATION_TYPE.LAP_BUTTON,
        durationValue: null,
      };
  }
}

function timed(
  durationType: WORKOUT_DURATION_TYPE,
  value: number | null | undefined,
): Pick<CreateWorkoutStepDto, 'durationType' | 'durationValue'> {
  return value && value > 0
    ? { durationType, durationValue: Math.round(value * 100) / 100 }
    : { durationType: WORKOUT_DURATION_TYPE.OPEN, durationValue: null };
}

/** A heart rate given as a FIT duration: bpm + 100, or a % of max HR */
function workoutHrBpm(value: number | undefined): number | null {
  if (value === undefined) return null;
  return value > 100 ? value - 100 : null;
}

function readTarget(
  fitStep: FitStep,
  sport: SPORT_TYPE | null,
  notes: string[],
  warnings: ImportWarning[],
): CreateWorkoutStepTarget | null {
  const low = fitStep.customTargetValueLow ?? 0;
  const high = fitStep.customTargetValueHigh ?? 0;
  const zone = fitStep.targetValue ?? 0;
  const custom = low > 0 || high > 0;

  switch (fitStep.targetType) {
    case 'heartRate':
    case 'heartRateLap':
      if (!custom) return zoneAsText('HR', zone, notes, warnings);
      return heartRate(low, high);
    case 'power':
    case 'power3s':
    case 'power10s':
    case 'power30s':
    case 'powerLap':
      if (!custom) return zoneAsText('Power', zone, notes, warnings);
      return power(low, high, sport);
    case 'speed':
    case 'speedLap': {
      if (!custom) return zoneAsText('Pace', zone, notes, warnings);
      const slow = Math.min(
        fitStep.customTargetSpeedLow ?? 0,
        fitStep.customTargetSpeedHigh ?? 0,
      );
      const fast = Math.max(
        fitStep.customTargetSpeedLow ?? 0,
        fitStep.customTargetSpeedHigh ?? 0,
      );
      return range(WORKOUT_TARGET_TYPE.PACE, slow || fast, fast || slow, null);
    }
    case 'cadence':
      return range(
        WORKOUT_TARGET_TYPE.CADENCE,
        fitStep.customTargetCadenceLow ?? low,
        fitStep.customTargetCadenceHigh ?? high,
        null,
      );
    default:
      return null;
  }
}

/** Both ends in the same unit: % of max HR, or bpm + 100 */
function heartRate(low: number, high: number): CreateWorkoutStepTarget | null {
  const percent = low <= 100 && high <= 100;
  if (percent) {
    return range(
      WORKOUT_TARGET_TYPE.HEARTRATE,
      low / 100,
      high / 100,
      METRIC_TYPE.HR_MAX,
    );
  }
  const bpm = (value: number) => (value > 100 ? value - 100 : null);
  return range(WORKOUT_TARGET_TYPE.HEARTRATE, bpm(low), bpm(high), null);
}

/** % of FTP up to 1000, watts + 1000 above */
function power(
  low: number,
  high: number,
  sport: SPORT_TYPE | null,
): CreateWorkoutStepTarget | null {
  const percent = low <= 1000 && high <= 1000;
  if (percent) {
    const running =
      sport === SPORT_TYPE.RUNNING || sport === SPORT_TYPE.TRAIL_RUNNING;
    return range(
      WORKOUT_TARGET_TYPE.POWER,
      low / 100,
      high / 100,
      running ? METRIC_TYPE.FTP_RUNNING : METRIC_TYPE.FTP_CYCLING,
    );
  }
  const watts = (value: number) => (value > 1000 ? value - 1000 : null);
  return range(WORKOUT_TARGET_TYPE.POWER, watts(low), watts(high), null);
}

function range(
  targetType: WORKOUT_TARGET_TYPE,
  low: number | null,
  high: number | null,
  metricType: METRIC_TYPE | null,
): CreateWorkoutStepTarget | null {
  const values = [low, high].filter(
    (value): value is number => value !== null && value > 0,
  );
  if (values.length === 0) return null;
  const precision = metricType ? 1000 : 100;
  const min = Math.round(Math.min(...values) * precision) / precision;
  const max = Math.round(Math.max(...values) * precision) / precision;
  return min === max
    ? { targetType, targetValue: min, metricType }
    : { targetType, targetMin: min, targetMax: max, metricType };
}

/**
 * Zones are the athlete's own; a library workout has no athlete yet, so the
 * zone stays as words the coach reads
 */
function zoneAsText(
  kind: string,
  zone: number,
  notes: string[],
  warnings: ImportWarning[],
): null {
  if (zone > 0) {
    notes.push(`${kind} zone ${zone}`);
    warnings.push({ code: 'zone_as_text', detail: `${kind} ${zone}` });
  }
  return null;
}
