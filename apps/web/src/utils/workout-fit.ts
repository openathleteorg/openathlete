import type {
  FileIdMesg,
  Profile,
  WorkoutMesg,
  WorkoutStepMesg,
} from '@garmin/fitsdk';

import {
  type Event,
  GARMIN_EXERCISES,
  WORKOUT_TARGET_TYPE,
  type WorkoutStep,
  type ZoneCandidate,
  catalogExercise,
  looksLikePercentage,
  zoneForTarget,
  zoneReferenceSchema,
  zoneValueForSport,
} from '@openathlete/shared';

type Step = Pick<
  WorkoutStep,
  | 'orderIndex'
  | 'stepType'
  | 'durationType'
  | 'durationValue'
  | 'name'
  | 'notes'
  | 'exerciseRef'
  | 'side'
  | 'tempo'
  | 'targets'
  | 'repeatBlock'
>;
type Target = Step['targets'][number];
type Options = {
  zones?: (ZoneCandidate & {
    values: { min: number; max: number; sports?: string[] | null }[];
  })[];
  metrics?: Record<string, { value: number } | undefined>;
};

const sports: Record<string, WorkoutMesg> = {
  RUNNING: { sport: 'running' },
  TRAIL_RUNNING: { sport: 'running', subSport: 'trail' },
  VIRTUAL_RUN: { sport: 'running', subSport: 'virtualActivity' },
  CYCLING: { sport: 'cycling' },
  VIRTUAL_RIDE: { sport: 'cycling', subSport: 'virtualActivity' },
  MOUNTAIN_BIKE_RIDE: { sport: 'cycling', subSport: 'mountain' },
  GRAVEL_RIDE: { sport: 'cycling', subSport: 'gravelCycling' },
  STRENGTH: { sport: 'training', subSport: 'strengthTraining' },
  WEIGHT_TRAINING: { sport: 'training', subSport: 'strengthTraining' },
};

export const canExportWorkoutFit = (event: Event) =>
  event.type === 'TRAINING' &&
  Object.hasOwn(sports, event.sport) &&
  !!event.workout?.steps.length;

// Opening calendar details should not fetch zones and metrics for a
// workout that already has all of its prescriptions in absolute units.
export function workoutFitLookups(event: Event) {
  const needs = { zones: false, metrics: false };
  if (event.type !== 'TRAINING' || !event.workout) return needs;
  function visit(steps: Step[]) {
    for (const step of steps) {
      if (step.repeatBlock) visit(step.repeatBlock.childSteps);
      for (const target of step.targets) {
        if (target.targetType === 'ZONE') needs.zones = true;
        if (target.metricType) needs.metrics = true;
      }
    }
  }
  visit(event.workout.steps);
  return needs;
}

export class WorkoutFitError extends Error {
  constructor(
    readonly reason: 'unsupported' | 'limit' | 'reference' = 'unsupported',
  ) {
    super(reason);
  }
}

function check(condition: unknown): asserts condition {
  if (!condition) throw new WorkoutFitError();
}

// Main FIT fields carry raw units, including the offsets distinguishing
// absolute HR and power from percentages. The SDK scales exerciseWeight itself.
function raw(value: number | null | undefined, scale = 1) {
  check(value != null && Number.isFinite(value) && value >= 0);
  const encoded = Math.round(value * scale);
  check(encoded < 0xffffffff && (value === 0 || encoded > 0));
  return encoded;
}

function duration(step: Step, strength: boolean): WorkoutStepMesg {
  const value = step.durationValue;
  if (step.durationType === 'OPEN' || step.durationType === 'LAP_BUTTON')
    return { durationType: 'open', durationValue: 0 };
  check(value != null && value > 0);
  switch (step.durationType) {
    case 'TIME':
      return { durationType: 'time', durationValue: raw(value, 1000) };
    case 'DISTANCE':
      return { durationType: 'distance', durationValue: raw(value, 100) };
    case 'CALORIES':
      return { durationType: 'calories', durationValue: raw(value) };
    case 'REPS':
      check(strength && Number.isInteger(value));
      return { durationType: 'reps', durationValue: raw(value) };
    case 'HR_BELOW':
    case 'HR_ABOVE':
      check(value <= 255);
      return {
        durationType:
          step.durationType === 'HR_BELOW' ? 'hrLessThan' : 'hrGreaterThan',
        durationValue: raw(value) + 100,
      };
    default:
      throw new WorkoutFitError();
  }
}

function bounds(target: Target) {
  const low = target.targetValue ?? target.targetMin;
  const high = target.targetValue ?? target.targetMax;
  check(
    low != null &&
      high != null &&
      Number.isFinite(low) &&
      Number.isFinite(high) &&
      low >= 0 &&
      high >= low,
  );
  return [low, high];
}

function customTarget(
  target: Target,
  sport: string,
  { zones = [], metrics }: Options,
) {
  let type: string = target.targetType;
  let low: number, high: number;
  let metric = target.metricType;
  if (type === 'ZONE') {
    const ref = zoneReferenceSchema.safeParse(target.zoneReference);
    const zone = zoneForTarget(
      {
        targetType: WORKOUT_TARGET_TYPE.ZONE,
        targetValue: target.targetValue,
        zoneReference: ref.success ? ref.data : null,
      },
      zones,
      sport,
    );
    const value = zone && zoneValueForSport(zone.values, sport);
    if (!zone || !value) throw new WorkoutFitError('reference');
    type = zone.type;
    metric = null;
    low = value.min;
    high = value.max;
    check(
      Number.isFinite(low) &&
        Number.isFinite(high) &&
        low >= 0 &&
        high >= low &&
        high > 0,
    );
    // Zone bounds use min/km, unlike absolute pace prescriptions (m/s).
    if (type === 'PACE') {
      check(low > 0 && high > 0);
      [low, high] = [1000 / (60 * high), 1000 / (60 * low)];
    } else if ((type === 'HEARTRATE' || type === 'POWER') && low === 0) {
      // FIT encodes zero as a percentage, so use the lowest absolute value.
      low = 1;
    }
  } else {
    [low, high] = bounds(target);
    // A share without its metric, as the workout view reads it
    if (!metric && looksLikePercentage(high)) {
      if (type === 'HEARTRATE') metric = 'HR_MAX';
      if (type === 'POWER')
        metric =
          sports[sport].sport === 'running' ? 'FTP_RUNNING' : 'FTP_CYCLING';
    }
  }
  check(low >= 0 && high >= low && high > 0);
  const targetTypes: Record<string, WorkoutStepMesg['targetType']> = {
    PACE: 'speed',
    HEARTRATE: 'heartRate',
    POWER: 'power',
    CADENCE: 'cadence',
  };
  const targetType = targetTypes[type];
  check(targetType);
  const percent =
    (type === 'POWER' &&
      metric ===
        (sports[sport].sport === 'running' ? 'FTP_RUNNING' : 'FTP_CYCLING')) ||
    (type === 'HEARTRATE' && metric === 'HR_MAX');
  if (metric && !percent) {
    // A percentage of a different reference (threshold HR, VMA, running
    // critical power) must use the athlete's actual metric.
    check(
      (type === 'PACE' && ['VMA', 'PACE_THRESHOLD'].includes(metric)) ||
        (type === 'HEARTRATE' && metric === 'HR_THRESHOLD') ||
        (type === 'POWER' &&
          metric ===
            (sports[sport].sport === 'running'
              ? 'CRITICAL_POWER_RUNNING'
              : 'CRITICAL_POWER_CYCLING')),
    );
    const reference = metrics?.[metric]?.value;
    if (!reference || !Number.isFinite(reference) || reference <= 0)
      throw new WorkoutFitError('reference');
    const factor = type === 'PACE' ? reference / 3.6 : reference;
    low *= factor;
    high *= factor;
  }
  const encode = (value: number) => {
    if (percent) {
      const result = raw(value, 100);
      check(result > 0 && result <= (type === 'POWER' ? 1000 : 100));
      return result;
    }
    switch (type) {
      case 'PACE':
        return raw(value, 1000);
      case 'HEARTRATE':
        check(value > 0 && value <= 255);
        return raw(value) + 100;
      case 'POWER':
        check(value > 0 && value <= 65534);
        return raw(value) + 1000;
      default:
        return raw(value);
    }
  };
  return {
    targetType,
    targetValue: 0,
    customTargetValueLow: encode(low),
    customTargetValueHigh: encode(high),
  };
}

// The shared catalog uses Garmin Connect's UPPER_SNAKE_CASE names. Look
// up their numeric IDs in the loaded FIT profile, scoped to the category.
function exerciseFields(ref: string, profile: typeof Profile): WorkoutStepMesg {
  const exercise = ref.startsWith('c:')
    ? GARMIN_EXERCISES[ref.slice(2)]
    : undefined;
  if (!exercise) return {};
  const [category, name] = exercise;
  const key = (s: string) => s.replaceAll('_', '').toLowerCase();
  const categoryName = Object.values(profile.types.exerciseCategory).find(
    (c) => key(c) === key(category),
  );
  if (!categoryName) return {};
  const names = profile.types[categoryName + 'ExerciseName'] ?? {};
  const id =
    name &&
    Object.keys(names).find((id) => key(names[Number(id)]) === key(name));
  return {
    exerciseCategory: categoryName as WorkoutStepMesg['exerciseCategory'],
    ...(id && { exerciseName: Number(id) }),
  };
}

function instructions(
  step: Step,
  sport: string,
  options: Options,
  profile: typeof Profile,
): WorkoutStepMesg {
  const strength = sports[sport].subSport === 'strengthTraining';
  const name =
    step.name?.trim() ||
    (step.exerciseRef && catalogExercise(step.exerciseRef)?.name);
  const notes = [step.notes, step.tempo, step.side].filter(Boolean);
  check(step.stepType !== 'REPEAT' && !step.repeatBlock);
  const message: WorkoutStepMesg = {
    ...duration(step, strength),
    ...(name && { wktStepName: name }),
    intensity: (
      {
        WARMUP: 'warmup',
        COOLDOWN: 'cooldown',
        INTERVAL_ACTIVE: 'interval',
        INTERVAL_REST: 'rest',
        FREE: 'active',
        STEADY: 'active',
      } as const
    )[step.stepType],
    targetType: 'open',
    targetValue: 0,
  };
  check(message.intensity);
  if (step.exerciseRef) {
    check(strength && name);
    Object.assign(message, exerciseFields(step.exerciseRef, profile));
  }
  for (const target of step.targets) {
    switch (target.targetType) {
      case 'OPEN':
        break;
      case 'RPE': {
        const [low, high] = bounds(target);
        check(low >= 1 && high <= 10);
        notes.push('RPE ' + (low === high ? low : low + '–' + high) + '/10');
        break;
      }
      case 'WEIGHT': {
        const [low, high] = bounds(target);
        check(
          strength &&
            message.exerciseWeight == null &&
            high === low &&
            Math.round(high * 100) < 65535,
        );
        message.exerciseWeight = high;
        message.weightDisplayUnit = 'kilogram';
        break;
      }
      default: {
        const range = customTarget(target, sport, options);
        if (message.targetType === 'open') Object.assign(message, range);
        else {
          check(
            !message.secondaryTargetType &&
              range.targetType !== message.targetType,
          );
          message.secondaryTargetType = range.targetType;
          message.secondaryTargetValue = 0;
          message.secondaryCustomTargetValueLow = range.customTargetValueLow;
          message.secondaryCustomTargetValueHigh = range.customTargetValueHigh;
        }
      }
    }
  }
  if (notes.length) message.notes = notes.join(' · ');
  // FIT field definitions have a one-byte size, including the string terminator.
  for (const text of [message.wktStepName, message.notes]) {
    if (text)
      check(
        !text.includes('\0') && new TextEncoder().encode(text).length < 255,
      );
  }
  return message;
}

function workoutSteps(
  input: Step[],
  sport: string,
  options: Options,
  profile: typeof Profile,
) {
  const steps: WorkoutStepMesg[] = [];
  function append(list: Step[], nested = false) {
    check(list.length);
    if (list.length > 100) throw new WorkoutFitError('limit');
    for (const step of [...list].sort((a, b) => a.orderIndex - b.orderIndex)) {
      if (step.stepType === 'REPEAT') {
        const block = step.repeatBlock;
        check(
          !nested &&
            block &&
            ['REPEAT', 'SUPERSET', 'CIRCUIT'].includes(block.kind ?? 'REPEAT'),
        );
        check(
          Number.isInteger(block.repetitions) &&
            block.repetitions >= 1 &&
            block.repetitions <= 99,
        );
        const start = steps.length;
        append(block.childSteps, true);
        if (block.repetitions > 1)
          steps.push({
            messageIndex: steps.length,
            durationType: 'repeatUntilStepsCmplt',
            durationValue: start,
            targetType: 'open',
            targetValue: block.repetitions,
          });
      } else {
        steps.push({
          messageIndex: steps.length,
          ...instructions(step, sport, options, profile),
        });
      }
      if (steps.length > 100) throw new WorkoutFitError('limit');
    }
  }
  append(input);
  return steps;
}

/** FIT type 5 is a standalone workout. Load Garmin's large profile on demand. */
export async function workoutFit(event: Event, options: Options = {}) {
  check(
    event.type === 'TRAINING' && event.workout && canExportWorkoutFit(event),
  );
  const { Encoder, Profile } = await import('@garmin/fitsdk');
  const steps = workoutSteps(
    event.workout.steps,
    event.sport,
    options,
    Profile,
  );
  check(
    event.name.trim() &&
      !event.name.includes('\0') &&
      new TextEncoder().encode(event.name).length < 255,
  );
  const fit = new Encoder();
  const file: FileIdMesg = {
    type: 'workout',
    manufacturer: 'development',
    product: 0,
    serialNumber: event.eventId,
    timeCreated: new Date(),
  };
  fit.onMesg(Profile.MesgNum.FILE_ID, file);
  const workout: WorkoutMesg = {
    ...sports[event.sport],
    wktName: event.name,
    numValidSteps: steps.length,
  };
  fit.onMesg(Profile.MesgNum.WORKOUT, workout);
  for (const step of steps) fit.onMesg(Profile.MesgNum.WORKOUT_STEP, step);
  return fit.close();
}
