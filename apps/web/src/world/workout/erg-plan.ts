import type { CreateWorkoutStepDto } from '@openathlete/shared';
import {
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
  getTargetIntensity,
} from '@openathlete/shared';

/**
 * A structured session as World rides it: a flat list of intervals, repeats
 * expanded, each with how it ends and the power the trainer should hold.
 */

export type IntervalEnd =
  | { type: 'time'; seconds: number }
  | { type: 'distance'; meters: number }
  /** Lap button, open, or a condition World cannot measure yet: "Next" */
  | { type: 'manual' };

export type IntervalTarget =
  /** ERG from `startW` to `endW` over the interval (equal when steady) */
  | {
      kind: 'power';
      startW: number;
      endW: number;
      rangeW: [number, number] | null;
    }
  /** No power target: the trainer follows the road (SIM) */
  | { kind: 'free' };

export interface ErgInterval {
  key: string;
  stepType: WORKOUT_STEP_TYPE;
  name: string | null;
  notes: string | null;
  end: IntervalEnd;
  target: IntervalTarget;
  /** Shown, not enforced: cadence and heart rate targets */
  cadenceRpm: [number, number] | null;
  heartRateBpm: [number, number] | null;
  /** Position in its repeat block, for "2/5" */
  repeat: { index: number; count: number } | null;
}

export interface ErgPlan {
  intervals: ErgInterval[];
  /** Seconds of the timed intervals; the others are not counted */
  timedSeconds: number;
  /** True when at least one interval holds a power: ERG has work to do */
  hasPower: boolean;
}

export interface PowerZone {
  id: number;
  minW: number;
  maxW: number;
}

export interface ErgContext {
  /** Latest metrics, { type: value } or { type: { value } } */
  metrics: Record<string, number | { value: number }> | undefined;
  /** The athlete's power zones for cycling, in watts */
  powerZones: PowerZone[];
  /** Their heart rate zones for cycling, bpm: a ZONE target may name one */
  heartRateZones?: { id: number; min: number; max: number }[];
}

const range = (
  min: number | null,
  max: number | null,
  value: number | null,
): [number, number] | null => {
  if (min !== null && max !== null && max >= min) return [min, max];
  if (value !== null) return [value, value];
  if (min !== null) return [min, min];
  if (max !== null) return [max, max];
  return null;
};

/**
 * The power range a step asks for, in watts: a POWER target (watts, or a
 * fraction of the cycling FTP, resolved by the shared getTargetIntensity), or
 * a ZONE target that names a power zone.
 */
export function powerRange(
  step: CreateWorkoutStepDto,
  context: ErgContext,
): [number, number] | null {
  for (const target of step.targets ?? []) {
    if (target.targetType === WORKOUT_TARGET_TYPE.POWER) {
      // Watts as they are; a fraction (0.95 with FTP_CYCLING, or alone,
      // which the shared helper reads as the cycling FTP) times the FTP
      const resolved = getTargetIntensity(target, context.metrics);
      const watts = range(resolved.min, resolved.max, resolved.value);
      if (watts && watts[1] > 0) return watts;
    }
    if (target.targetType === WORKOUT_TARGET_TYPE.ZONE && target.targetValue) {
      const zone = context.powerZones.find((z) => z.id === target.targetValue);
      if (zone) {
        // A top zone has no real ceiling (often 9999 W): hold its floor
        const open = zone.maxW > zone.minW * 2;
        return open ? [zone.minW, zone.minW] : [zone.minW, zone.maxW];
      }
    }
  }
  return null;
}

function otherRange(
  step: CreateWorkoutStepDto,
  type: WORKOUT_TARGET_TYPE,
  context: ErgContext,
): [number, number] | null {
  const target = step.targets?.find((t) => t.targetType === type);
  if (!target) {
    // "Zone 2 (heart rate)": a ZONE target naming one of the rider's zones
    if (type !== WORKOUT_TARGET_TYPE.HEARTRATE) return null;
    const zone = step.targets
      ?.filter((t) => t.targetType === WORKOUT_TARGET_TYPE.ZONE)
      .map((t) => context.heartRateZones?.find((z) => z.id === t.targetValue))
      .find(Boolean);
    return zone ? [Math.round(zone.min), Math.round(zone.max)] : null;
  }
  const resolved =
    type === WORKOUT_TARGET_TYPE.HEARTRATE
      ? getTargetIntensity(target, context.metrics)
      : {
          value: target.targetValue ?? null,
          min: target.targetMin ?? null,
          max: target.targetMax ?? null,
        };
  const values = range(resolved.min, resolved.max, resolved.value);
  return values ? [Math.round(values[0]), Math.round(values[1])] : null;
}

function endOf(step: CreateWorkoutStepDto): IntervalEnd {
  const value = step.durationValue ?? 0;
  if (step.durationType === WORKOUT_DURATION_TYPE.TIME && value > 0)
    return { type: 'time', seconds: value };
  if (step.durationType === WORKOUT_DURATION_TYPE.DISTANCE && value > 0)
    return { type: 'distance', meters: value };
  return { type: 'manual' };
}

/**
 * Warm-ups climb from the bottom of their range to the top, cool-downs come
 * down; other steps hold the middle of their range.
 */
function targetOf(
  step: CreateWorkoutStepDto,
  context: ErgContext,
): IntervalTarget {
  const watts = powerRange(step, context);
  if (!watts) return { kind: 'free' };
  const [low, high] = watts.map(Math.round) as [number, number];
  const middle = Math.round((low + high) / 2);
  if (step.stepType === WORKOUT_STEP_TYPE.WARMUP && low !== high)
    return { kind: 'power', startW: low, endW: high, rangeW: [low, high] };
  if (step.stepType === WORKOUT_STEP_TYPE.COOLDOWN && low !== high)
    return { kind: 'power', startW: high, endW: low, rangeW: [low, high] };
  return {
    kind: 'power',
    startW: middle,
    endW: middle,
    rangeW: low !== high ? [low, high] : null,
  };
}

export function buildErgPlan(
  steps: CreateWorkoutStepDto[],
  context: ErgContext,
): ErgPlan {
  const intervals: ErgInterval[] = [];
  const add = (
    step: CreateWorkoutStepDto,
    key: string,
    repeat: ErgInterval['repeat'],
  ) => {
    intervals.push({
      key,
      stepType: step.stepType,
      name: step.name ?? null,
      notes: step.notes ?? null,
      end: endOf(step),
      target: targetOf(step, context),
      cadenceRpm: otherRange(step, WORKOUT_TARGET_TYPE.CADENCE, context),
      heartRateBpm: otherRange(step, WORKOUT_TARGET_TYPE.HEARTRATE, context),
      repeat,
    });
  };
  steps.forEach((step, i) => {
    const block = step.repeatBlock;
    if (block && block.childSteps.length > 0) {
      for (let r = 0; r < block.repetitions; r += 1)
        block.childSteps.forEach((child, c) =>
          add(child, `${i}.${r}.${c}`, {
            index: r + 1,
            count: block.repetitions,
          }),
        );
    } else if (step.stepType !== WORKOUT_STEP_TYPE.REPEAT) {
      add(step, `${i}`, null);
    }
  });
  return {
    intervals,
    timedSeconds: intervals.reduce(
      (sum, i) => sum + (i.end.type === 'time' ? i.end.seconds : 0),
      0,
    ),
    hasPower: intervals.some((i) => i.target.kind === 'power'),
  };
}
