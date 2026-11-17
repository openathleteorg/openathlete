import { stepTypeLabel } from '@/components/session-builder/step-type-label';
import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';
import { useMemo } from 'react';

import type { ErgInterval, ErgPlan } from '../workout/erg-plan';
import {
  type ErgSessionState,
  currentInterval,
  intervalProgress,
  targetPower,
} from '../workout/erg-session';
import { formatClock } from './format';

function intervalLength(interval: ErgInterval): string {
  const end = interval.end;
  if (end.type === 'time') return formatClock(end.seconds);
  if (end.type === 'distance') return `${(end.meters / 1000).toFixed(1)} km`;
  return '';
}

function remaining(interval: ErgInterval, state: ErgSessionState): string {
  const end = interval.end;
  if (end.type === 'time')
    return formatClock(Math.ceil(end.seconds - state.intervalElapsedS));
  if (end.type === 'distance')
    return `${Math.max(0, (end.meters - state.intervalDistanceM) / 1000).toFixed(2)} km`;
  return '';
}

/** Watts as a bar height: the hardest interval fills the strip */
function SessionStrip({
  plan,
  state,
}: {
  plan: ErgPlan;
  state: ErgSessionState;
}) {
  const bars = useMemo(() => {
    const top = Math.max(
      1,
      ...plan.intervals.map((i) =>
        i.target.kind === 'power'
          ? Math.max(i.target.startW, i.target.endW)
          : 0,
      ),
    );
    // Untimed intervals get a minute's width, so they show
    const width = (i: ErgInterval) =>
      i.end.type === 'time' ? i.end.seconds : 60;
    const total = plan.intervals.reduce((sum, i) => sum + width(i), 0);
    let x = 0;
    return plan.intervals.map((interval) => {
      const w = (width(interval) / total) * 1000;
      const h = (watts: number) => 4 + (watts / top) * 36;
      const target = interval.target;
      const y0 = 40 - (target.kind === 'power' ? h(target.startW) : 6);
      const y1 = 40 - (target.kind === 'power' ? h(target.endW) : 6);
      const points = `${x},40 ${x},${y0} ${x + w},${y1} ${x + w},40`;
      const bar = {
        key: interval.key,
        x,
        w,
        points,
        free: target.kind === 'free',
      };
      x += w;
      return bar;
    });
  }, [plan]);
  const interval = currentInterval(plan, state);
  const current = bars[state.index];
  const cursor = state.finished
    ? 1000
    : current
      ? current.x +
        current.w * (interval ? (intervalProgress(interval, state) ?? 0) : 0)
      : 0;
  return (
    <svg
      viewBox="0 0 1000 40"
      preserveAspectRatio="none"
      className="h-8 w-full"
      aria-hidden
    >
      {bars.map((bar, index) => (
        <polygon
          key={bar.key}
          points={bar.points}
          className={cn(
            bar.free ? 'fill-white/20' : 'fill-sky-300/60',
            index < state.index && 'opacity-40',
            index === state.index && !state.finished && 'fill-emerald-300',
          )}
        />
      ))}
      <line
        x1={cursor}
        x2={cursor}
        y1={0}
        y2={40}
        className="stroke-white"
        strokeWidth={3}
      />
    </svg>
  );
}

/**
 * The session under way: what to hold, for how long, what comes next. Kept
 * to one panel so the screen stays a riding screen.
 */
export function WorkoutPanel({
  name,
  plan,
  state,
  powerW,
  erg,
  onSkip,
  onPrevious,
  onBias,
}: {
  name: string;
  plan: ErgPlan;
  state: ErgSessionState;
  powerW: number | null;
  /** False when the trainer cannot hold a power */
  erg: boolean;
  onSkip: () => void;
  onPrevious: () => void;
  onBias: (delta: number) => void;
}) {
  const interval = currentInterval(plan, state);
  const next = plan.intervals[state.index + 1];
  const target = targetPower(plan, state);
  const range =
    interval?.target.kind === 'power' ? interval.target.rangeW : null;
  // In the band, or within 5 % of a single target
  const inBand =
    target !== null && powerW !== null
      ? range
        ? powerW >= range[0] * (1 + state.bias) &&
          powerW <= range[1] * (1 + state.bias)
        : Math.abs(powerW - target) <= target * 0.05
      : null;

  return (
    <div
      className="w-80 space-y-3 rounded-xl bg-black/35 p-4 backdrop-blur"
      data-world-workout
    >
      <div className="truncate text-xs tracking-widest text-white/50 uppercase">
        {m.world_workout_session({ name })}
      </div>
      {interval ? (
        <>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium">
              {interval.name || stepTypeLabel(interval.stepType)}
              {interval.repeat && (
                <span className="ml-2 text-white/50">
                  {interval.repeat.index}/{interval.repeat.count}
                </span>
              )}
            </span>
            <span className="font-mono text-2xl tabular-nums">
              {remaining(interval, state)}
            </span>
          </div>
          {target !== null ? (
            <div className="flex items-baseline gap-2">
              <span className="text-xs text-white/50 uppercase">
                {m.world_workout_target()}
              </span>
              <span
                className={cn(
                  'font-mono text-4xl font-semibold tabular-nums',
                  inBand === true && 'text-emerald-300',
                  inBand === false && 'text-amber-300',
                )}
              >
                {target}
              </span>
              <span className="text-sm text-white/60">W</span>
              {range && (
                <span className="ml-auto font-mono text-xs text-white/50">
                  {Math.round(range[0] * (1 + state.bias))}–
                  {Math.round(range[1] * (1 + state.bias))}
                </span>
              )}
            </div>
          ) : (
            <p className="text-sm text-white/70">{m.world_workout_free()}</p>
          )}
          {(interval.cadenceRpm || interval.heartRateBpm) && (
            <div className="flex gap-4 font-mono text-xs text-white/60">
              {interval.cadenceRpm && (
                <span>{interval.cadenceRpm.join('–')} rpm</span>
              )}
              {interval.heartRateBpm && (
                <span>{interval.heartRateBpm.join('–')} bpm</span>
              )}
            </div>
          )}
          {interval.end.type === 'manual' && (
            <p className="text-sm text-amber-200">
              {m.world_workout_press_next()}
            </p>
          )}
          {interval.notes && (
            <p className="text-sm text-white/70">{interval.notes}</p>
          )}
          {next && (
            <p className="text-xs text-white/50">
              {next.target.kind === 'power'
                ? m.world_workout_next({
                    duration: intervalLength(next),
                    watts: Math.round(next.target.startW * (1 + state.bias)),
                  })
                : m.world_workout_next_free({ duration: intervalLength(next) })}
            </p>
          )}
        </>
      ) : (
        <p className="text-sm text-emerald-200">{m.world_workout_done()}</p>
      )}
      {!erg && plan.hasPower && (
        <p className="text-xs text-amber-200">{m.world_workout_no_erg()}</p>
      )}
      <SessionStrip plan={plan} state={state} />
      <div className="flex items-center gap-1">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="text-white hover:bg-white/10"
          aria-label={m.world_workout_previous()}
          onClick={onPrevious}
        >
          <ChevronLeft />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="text-white hover:bg-white/10"
          aria-label={m.world_workout_skip()}
          onClick={onSkip}
          disabled={state.finished}
        >
          <ChevronRight />
        </Button>
        <span className="ml-auto text-xs text-white/60 tabular-nums">
          {m.world_workout_intensity({
            percent: `${Math.round((1 + state.bias) * 100)} %`,
          })}
        </span>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="text-white hover:bg-white/10"
          aria-label={m.world_workout_easier()}
          onClick={() => onBias(-0.05)}
        >
          <Minus />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="text-white hover:bg-white/10"
          aria-label={m.world_workout_harder()}
          onClick={() => onBias(0.05)}
        >
          <Plus />
        </Button>
      </div>
    </div>
  );
}
