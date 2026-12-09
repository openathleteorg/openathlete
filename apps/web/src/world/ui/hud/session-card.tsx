import { stepTypeLabel } from '@/components/session-builder/step-type-label';
import { m } from '@/paraglide/messages';

import type { ErgInterval, ErgPlan } from '../../workout/erg-plan';
import {
  type ErgSessionState,
  currentInterval,
  intervalGoal,
  intervalProgress,
  targetBand,
  targetPower,
  timeLeft,
} from '../../workout/erg-session';
import { powerZone, zoneColor } from '../../workout/zones';
import { formatClock, formatKm } from '../format';
import { Chip, SessionBlocks } from '../kit';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MinusIcon,
  PlusIcon,
} from '../kit/icons';
import { goalLabel } from './goal-label';

const intervalName = (interval: ErgInterval) =>
  interval.name || stepTypeLabel(interval.stepType);

function intervalLength(interval: ErgInterval): string {
  if (interval.end.type === 'time') return formatClock(interval.end.seconds);
  if (interval.end.type === 'distance')
    return `${formatKm(interval.end.meters, 1)} km`;
  return '';
}

/** Below, on, above the band: the live figure's colour */
function goalTone(value: number | null, band: [number, number]) {
  if (value === null) return 'var(--w-mute)';
  if (value < band[0]) return 'var(--w-sky)';
  if (value > band[1]) return 'var(--w-mango)';
  return 'var(--w-mint)';
}

/** What is left of the interval: a clock, a distance, or nothing */
function remaining(plan: ErgPlan, state: ErgSessionState): string {
  const interval = currentInterval(plan, state);
  const seconds = timeLeft(plan, state);
  if (seconds !== null) return formatClock(Math.ceil(seconds));
  if (interval?.end.type === 'distance')
    return `${formatKm(Math.max(0, interval.end.meters - state.intervalDistanceM), 2)} km`;
  return '–';
}

/**
 * The session in one card: what to hold, for how long, what comes next, and
 * the rider's hands on it (previous, next, easier, harder).
 */
export function SessionCard({
  name,
  plan,
  state,
  ftpW,
  erg,
  heartRateBpm,
  cadenceRpm,
  onSkip,
  onPrevious,
  onBias,
}: {
  name: string;
  plan: ErgPlan;
  state: ErgSessionState;
  ftpW: number | null;
  /** False when the trainer cannot hold a power */
  erg: boolean;
  /** Live, for a step that targets them */
  heartRateBpm: number | null;
  cadenceRpm: number | null;
  onSkip: () => void;
  onPrevious: () => void;
  onBias: (delta: number) => void;
}) {
  const interval = currentInterval(plan, state);
  const next = plan.intervals[state.index + 1];
  const target = targetPower(plan, state);
  const band = targetBand(plan, state);
  const progress = interval ? (intervalProgress(interval, state) ?? 0) : 1;
  const goal = interval && target === null ? intervalGoal(interval) : null;
  const goalValue =
    goal?.metric === 'heartRate'
      ? heartRateBpm
      : goal?.metric === 'cadence' && cadenceRpm !== null
        ? Math.round(cadenceRpm)
        : null;
  const color =
    target !== null && ftpW
      ? zoneColor(powerZone(target, ftpW))
      : 'var(--w-sky)';

  return (
    <section
      className="w-session"
      aria-label={m.world_workout_session({ name })}
    >
      <header className="flex items-center justify-between gap-2">
        <h2 className="w-label truncate">{name}</h2>
        {plan.hasPower && (
          <Chip tone={erg ? 'mint' : 'mango'} dot>
            {erg ? m.world_mode_erg() : m.world_read_only()}
          </Chip>
        )}
      </header>

      {interval ? (
        <>
          <div className="my-[0.9em] flex items-center gap-[0.9em]">
            <div>
              <div className="w-session-time">{remaining(plan, state)}</div>
              {interval.end.type !== 'manual' && (
                <div className="w-progress mt-[0.5em] w-[4.5em]">
                  <div
                    style={{ width: `${progress * 100}%`, background: color }}
                  />
                </div>
              )}
            </div>
            <div className="min-w-0">
              <div className="w-session-name truncate">
                {intervalName(interval)}
                {interval.repeat && (
                  <span className="ml-[0.35em] text-[0.82em] text-[var(--w-mute)]">
                    {interval.repeat.index}/{interval.repeat.count}
                  </span>
                )}
              </div>
              <div className="w-session-target">
                {target !== null ? (
                  <>
                    {m.world_workout_target()} <b>{target}</b> W
                    {band && ` · ${band[0]}–${band[1]}`}
                  </>
                ) : goal ? (
                  <>
                    {m.world_workout_target()} {goalLabel(interval)}
                    {' · '}
                    <b style={{ color: goalTone(goalValue, goal.band) }}>
                      {goalValue ?? '–'}
                    </b>
                  </>
                ) : (
                  m.world_workout_free()
                )}
              </div>
            </div>
          </div>

          {target !== null &&
            (interval.cadenceRpm || interval.heartRateBpm) && (
              <p className="mb-[0.6em] text-[0.8em] text-[var(--w-mute)] tabular-nums">
                {[
                  interval.cadenceRpm && `${interval.cadenceRpm.join('–')} rpm`,
                  interval.heartRateBpm &&
                    `${interval.heartRateBpm.join('–')} bpm`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          {interval.end.type === 'manual' && (
            <p className="mb-[0.6em] text-[0.85em] text-[var(--w-mango)]">
              {m.world_workout_press_next()}
            </p>
          )}
          {interval.notes && (
            <p className="mb-[0.6em] text-[0.85em] text-[var(--w-text-soft)]">
              {interval.notes}
            </p>
          )}
        </>
      ) : (
        <p className="my-[0.9em] text-[0.9em] text-[var(--w-mint)]">
          {m.world_workout_done()}
        </p>
      )}

      <SessionBlocks
        plan={plan}
        ftpW={ftpW}
        index={state.finished ? plan.intervals.length : state.index}
        progress={progress}
        className="h-[2.2em]"
      />

      {next && (
        <p className="mt-[0.8em] text-[0.8em] text-[var(--w-mute)]">
          {next.target.kind === 'power'
            ? m.world_workout_next({
                duration: intervalLength(next),
                watts: Math.round(next.target.startW * (1 + state.bias)),
              })
            : goalLabel(next)
              ? m.world_workout_next_goal({
                  duration: intervalLength(next),
                  goal: goalLabel(next)!,
                })
              : m.world_workout_next_free({ duration: intervalLength(next) })}
        </p>
      )}
      {!erg && plan.hasPower && (
        <p className="mt-[0.6em] text-[0.8em] text-[var(--w-mango)]">
          {m.world_workout_no_erg()}
        </p>
      )}

      <div className="mt-[0.9em] flex items-center gap-[0.4em]" role="group">
        <button
          type="button"
          className="w-mini"
          aria-label={m.world_workout_previous()}
          aria-keyshortcuts="ArrowLeft"
          onClick={onPrevious}
        >
          <ChevronLeftIcon />
        </button>
        <button
          type="button"
          className="w-mini"
          aria-label={m.world_workout_skip()}
          aria-keyshortcuts="ArrowRight"
          disabled={state.finished}
          onClick={onSkip}
        >
          <ChevronRightIcon />
        </button>
        <button
          type="button"
          className="w-mini ml-auto"
          aria-label={m.world_workout_easier()}
          aria-keyshortcuts="ArrowDown"
          onClick={() => onBias(-0.05)}
        >
          <MinusIcon />
        </button>
        <span
          className="min-w-[3.4em] text-center text-[0.85em] font-semibold tabular-nums"
          aria-live="polite"
        >
          <span className="sr-only">{m.world_workout_intensity_label()} </span>
          {Math.round((1 + state.bias) * 100)} %
        </span>
        <button
          type="button"
          className="w-mini"
          aria-label={m.world_workout_harder()}
          aria-keyshortcuts="ArrowUp"
          onClick={() => onBias(0.05)}
        >
          <PlusIcon />
        </button>
      </div>
    </section>
  );
}
