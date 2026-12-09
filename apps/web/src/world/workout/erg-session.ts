import type { ErgInterval, ErgPlan } from './erg-plan';

/**
 * Where the rider is in the session. Pure: the ride loop feeds it time and
 * distance, so every rule is tested with chosen numbers.
 */
export interface ErgSessionState {
  index: number;
  /** s and m into the interval under way */
  intervalElapsedS: number;
  intervalDistanceM: number;
  finished: boolean;
  /**
   * Intensity offset the rider chose, as a fraction (+0.05 = 5 % harder),
   * the bias trainer apps offer when a session feels off
   */
  bias: number;
}

export const BIAS_STEP = 0.05;
const BIAS_LIMIT = 0.5;

export const initialSession = (plan: ErgPlan): ErgSessionState => ({
  index: 0,
  intervalElapsedS: 0,
  intervalDistanceM: 0,
  finished: plan.intervals.length === 0,
  bias: 0,
});

export const currentInterval = (
  plan: ErgPlan,
  state: ErgSessionState,
): ErgInterval | null =>
  state.finished ? null : (plan.intervals[state.index] ?? null);

const enter = (
  plan: ErgPlan,
  state: ErgSessionState,
  index: number,
): ErgSessionState => ({
  ...state,
  index: Math.min(index, plan.intervals.length),
  intervalElapsedS: 0,
  intervalDistanceM: 0,
  finished: index >= plan.intervals.length,
});

/**
 * Moves on by `dtS` and `distanceM`. A timed interval that ends inside the
 * step hands what is left of it to the next, so a session lasts what it says
 * whatever the frame rate.
 */
export function advanceSession(
  plan: ErgPlan,
  state: ErgSessionState,
  dtS: number,
  distanceM: number,
): ErgSessionState {
  let next = state;
  let time = dtS;
  let distance = distanceM;
  // At most one pass per interval: a zero-length one cannot loop forever
  for (let guard = 0; guard <= plan.intervals.length; guard += 1) {
    const interval = currentInterval(plan, next);
    if (!interval) return next;
    const end = interval.end;
    if (end.type === 'time') {
      const left = end.seconds - next.intervalElapsedS;
      if (time < left) {
        return {
          ...next,
          intervalElapsedS: next.intervalElapsedS + time,
          intervalDistanceM: next.intervalDistanceM + distance,
        };
      }
      const share = time > 0 ? left / time : 0;
      time -= left;
      distance -= distance * share;
      next = enter(plan, next, next.index + 1);
    } else if (end.type === 'distance') {
      const left = end.meters - next.intervalDistanceM;
      if (distance < left) {
        return {
          ...next,
          intervalElapsedS: next.intervalElapsedS + time,
          intervalDistanceM: next.intervalDistanceM + distance,
        };
      }
      const share = distance > 0 ? left / distance : 0;
      distance -= left;
      time -= time * share;
      next = enter(plan, next, next.index + 1);
    } else {
      return {
        ...next,
        intervalElapsedS: next.intervalElapsedS + time,
        intervalDistanceM: next.intervalDistanceM + distance,
      };
    }
  }
  return next;
}

export const skipInterval = (plan: ErgPlan, state: ErgSessionState) =>
  state.finished ? state : enter(plan, state, state.index + 1);

/** Back to the start of this interval, or the previous one in its first 5 s */
export function previousInterval(
  plan: ErgPlan,
  state: ErgSessionState,
): ErgSessionState {
  if (state.finished) return enter(plan, state, plan.intervals.length - 1);
  return enter(
    plan,
    state,
    state.intervalElapsedS < 5 ? Math.max(0, state.index - 1) : state.index,
  );
}

export const adjustBias = (state: ErgSessionState, delta: number) => ({
  ...state,
  bias:
    Math.round(
      Math.min(BIAS_LIMIT, Math.max(-BIAS_LIMIT, state.bias + delta)) * 100,
    ) / 100,
});

/** How far into the interval, 0 to 1; null for one ended by hand */
export function intervalProgress(
  interval: ErgInterval,
  state: ErgSessionState,
): number | null {
  const end = interval.end;
  if (end.type === 'time')
    return Math.min(1, state.intervalElapsedS / end.seconds);
  if (end.type === 'distance')
    return Math.min(1, state.intervalDistanceM / end.meters);
  return null;
}

/** The watts the trainer should hold now, the bias applied; null: free ride */
export function targetPower(
  plan: ErgPlan,
  state: ErgSessionState,
): number | null {
  const interval = currentInterval(plan, state);
  if (!interval || interval.target.kind !== 'power') return null;
  const { startW, endW } = interval.target;
  const t = intervalProgress(interval, state) ?? 0;
  return Math.round((startW + (endW - startW) * t) * (1 + state.bias));
}

/** Without a range, a single target counts as held within ±5 % */
export const TARGET_TOLERANCE = 0.05;

/**
 * The watts that count as on target now: the step's range scaled by the
 * rider's intensity, or the target ±5 %. Null without a power target.
 */
export function targetBand(
  plan: ErgPlan,
  state: ErgSessionState,
): [number, number] | null {
  const interval = currentInterval(plan, state);
  const target = targetPower(plan, state);
  if (!interval || interval.target.kind !== 'power' || target === null)
    return null;
  const range = interval.target.rangeW;
  if (range && range[1] > range[0])
    return [
      Math.round(range[0] * (1 + state.bias)),
      Math.round(range[1] * (1 + state.bias)),
    ];
  return [
    Math.round(target * (1 - TARGET_TOLERANCE)),
    Math.round(target * (1 + TARGET_TOLERANCE)),
  ];
}

export type GoalMetric = 'power' | 'heartRate' | 'cadence';

/** A single heart rate or cadence counts as held within this, either way */
const GOAL_SLACK = { heartRate: 5, cadence: 5 } as const;

/**
 * What the rider aims at now and the band that counts as on it: the power
 * when the step has one (ERG holds it), else the heart rate, else the
 * cadence, both up to the rider's legs. Null when the step asks for nothing.
 */
export function currentGoal(
  plan: ErgPlan,
  state: ErgSessionState,
): { metric: GoalMetric; band: [number, number] } | null {
  const power = targetBand(plan, state);
  if (power) return { metric: 'power', band: power };
  const interval = currentInterval(plan, state);
  return interval ? intervalGoal(interval) : null;
}

/** The heart rate or cadence an interval without power asks for */
export function intervalGoal(
  interval: ErgInterval,
): { metric: 'heartRate' | 'cadence'; band: [number, number] } | null {
  const metric = interval.heartRateBpm
    ? 'heartRate'
    : interval.cadenceRpm
      ? 'cadence'
      : null;
  if (!metric) return null;
  const [low, high] =
    metric === 'heartRate' ? interval.heartRateBpm! : interval.cadenceRpm!;
  const slack = low === high ? GOAL_SLACK[metric] : 0;
  return { metric, band: [low - slack, high + slack] };
}

/** s left in a timed interval; null for a distance or a manual one */
export function timeLeft(plan: ErgPlan, state: ErgSessionState): number | null {
  const interval = currentInterval(plan, state);
  if (!interval || interval.end.type !== 'time') return null;
  return Math.max(0, interval.end.seconds - state.intervalElapsedS);
}
