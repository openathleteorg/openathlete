import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { useEffect, useRef } from 'react';

import type { WorldEffortResult, WorldLeaderboard } from '@openathlete/shared';

import type { RouteSegment } from '../../island/segments';
import { rankAmong } from '../../ride/segment-timer';
import { Confetti } from './celebrations';
import { formatSegmentTime, segmentName } from './segment-name';
import { SparkIcon } from './spark';
import { useRolling } from './use-rolling';

/** What the segment panel shows: the next one coming, or the one under way */
export type SegmentHud =
  | {
      phase: 'ahead';
      placed: RouteSegment;
      inM: number;
      board: WorldLeaderboard | null;
    }
  | {
      phase: 'live';
      placed: RouteSegment;
      elapsedS: number;
      doneM: number;
      projectedS: number;
      board: WorldLeaderboard | null;
    };

/** A segment just finished, and what the server made of it */
export interface SegmentOutcome {
  key: number;
  placed: RouteSegment;
  timeMs: number;
  avgPowerW: number;
  /** null while it is sent; false when it could not be */
  result: WorldEffortResult | null | false;
}

/** The kind's badge: polka dots for a climb, green chevrons for a sprint */
function KindBadge({ placed }: { placed: RouteSegment }) {
  const sprint = placed.segment.kind === 'sprint';
  return (
    <span
      className={cn(
        'w-display inline-flex items-center gap-[0.35em] rounded-full px-[0.6em] py-[0.15em] text-[0.7em] font-bold tracking-[0.08em] uppercase',
        sprint ? 'bg-[#1fae55] text-white' : 'bg-white text-[#d4202c]',
      )}
      style={
        sprint
          ? undefined
          : {
              backgroundImage:
                'radial-gradient(circle at 30% 40%, rgb(212 32 44 / 0.22) 0 18%, transparent 19%), radial-gradient(circle at 75% 70%, rgb(212 32 44 / 0.22) 0 14%, transparent 15%)',
            }
      }
    >
      {sprint ? '»' : '▲'}{' '}
      {sprint ? m.world_segment_kind_sprint() : m.world_segment_kind_climb()}
    </span>
  );
}

/** The rider's best and rank, or the invitation to set one */
function Standing({ board }: { board: WorldLeaderboard | null }) {
  if (!board) return null;
  if (board.myBestMs === null)
    return (
      <p className="text-[0.8em] text-[var(--w-text-soft)]">
        {board.riders > 0
          ? m.world_segment_no_time_riders({ riders: board.riders })
          : m.world_segment_no_time()}
      </p>
    );
  return (
    <p className="flex flex-wrap items-baseline gap-x-[0.5em] text-[0.8em] text-[var(--w-text-soft)]">
      <span>{m.world_segment_record()}</span>
      <span className="w-display font-bold text-white tabular-nums">
        {formatSegmentTime(board.myBestMs)}
      </span>
      <span>·</span>
      <span>
        {m.world_segment_rank({
          rank: board.myRank ?? 1,
          riders: board.riders,
        })}
      </span>
    </p>
  );
}

/**
 * The segment ahead or under way, on the left of the HUD as the leaders'
 * boards are in other games. Coming: its name, how far, the rider's record
 * and rank. Under way: the time running, a bar with the rider's dot and
 * the ghost of their record, how far ahead of or behind it (smoothed: a
 * raw difference flickers), the rank the pace points to and who is just
 * ahead there
 */
export function SegmentPanel({ hud }: { hud: SegmentHud }) {
  const { placed, board } = hud;
  const smoothed = useRef<number | null>(null);
  if (hud.phase === 'ahead') smoothed.current = null;

  if (hud.phase === 'ahead')
    return (
      <div className="w-panel w-slide-in grid w-[min(20em,44vw)] gap-[0.45em] rounded-[1.1em] p-[0.9em]">
        <div className="flex items-center justify-between gap-[0.6em]">
          <KindBadge placed={placed} />
          <span className="text-[0.75em] font-semibold text-[var(--w-mute)] tabular-nums">
            {m.world_segment_in({
              distance:
                hud.inM >= 1000
                  ? `${(hud.inM / 1000).toFixed(1)} km`
                  : `${Math.round(hud.inM / 10) * 10} m`,
            })}
          </span>
        </div>
        <h3 className="w-display text-[1.2em] leading-tight font-bold">
          {segmentName(placed)}
        </h3>
        <p className="text-[0.75em] text-[var(--w-mute)]">
          {placed.segment.kind === 'climb'
            ? `${(placed.segment.lengthM / 1000).toFixed(1)} km · ${(placed.segment.grade * 100).toFixed(1)} % · +${placed.segment.gainM} m`
            : `${placed.segment.lengthM} m`}
        </p>
        <Standing board={board} />
      </div>
    );

  const length = placed.segment.lengthM;
  const best = board?.myBestMs ?? null;
  const raw = best === null ? null : hud.projectedS * 1000 - best;
  if (raw !== null)
    smoothed.current =
      smoothed.current === null ? raw : smoothed.current * 0.85 + raw * 0.15;
  const delta = smoothed.current;
  // Ranked against the others: the rider's own best set aside
  const others = (board?.times ?? []).slice();
  if (best !== null) others.splice(others.indexOf(best), 1);
  const projectedMs = hud.projectedS * 1000;
  const rank = rankAmong(others, projectedMs);
  const target = rank > 1 ? others[rank - 2] : null;
  const ghost =
    best === null ? null : Math.min(1, (hud.elapsedS * 1000) / best);
  return (
    <div className="w-panel grid w-[min(20em,44vw)] gap-[0.5em] rounded-[1.1em] p-[0.9em]">
      <div className="flex items-center justify-between gap-[0.6em]">
        <KindBadge placed={placed} />
        <span className="truncate text-[0.75em] font-semibold text-[var(--w-text-soft)]">
          {segmentName(placed)}
        </span>
      </div>
      <div className="flex items-end justify-between gap-[0.6em]">
        <span className="w-display text-[2.3em] leading-none font-bold tabular-nums">
          {formatSegmentTime(hud.elapsedS * 1000)}
        </span>
        {delta !== null && (
          <span
            className={cn(
              'w-display rounded-full px-[0.55em] py-[0.15em] text-[0.95em] font-bold tabular-nums',
              delta <= 0
                ? 'bg-[#4cffa9] text-[#050c34]'
                : 'bg-[#ff6b81] text-white',
            )}
            aria-label={m.world_segment_vs_record()}
          >
            {delta <= 0 ? '−' : '+'}
            {Math.abs(delta / 1000).toFixed(1)} s
          </span>
        )}
      </div>
      {/* The rider's dot, and the ghost of their record */}
      <div className="relative h-[0.5em] rounded-full bg-[rgb(238_242_255/0.15)]">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#6ec1fc] to-[#4cffa9]"
          style={{ width: `${Math.min(100, (hud.doneM / length) * 100)}%` }}
        />
        {ghost !== null && (
          <span
            className="absolute top-1/2 size-[0.85em] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/70 bg-white/15"
            style={{ left: `${ghost * 100}%` }}
            title={m.world_segment_record()}
          />
        )}
      </div>
      <div className="flex items-center justify-between gap-[0.6em] text-[0.8em]">
        <span className="text-[var(--w-text-soft)]">
          {m.world_segment_projected()}{' '}
          <span className="w-display text-[1.15em] font-bold text-white tabular-nums">
            {formatSegmentTime(projectedMs)}
          </span>
        </span>
        <span className="w-display font-bold text-[var(--w-mango)]">
          {m.world_segment_place({ rank, riders: others.length + 1 })}
        </span>
      </div>
      {target !== null && (
        <p className="text-[0.75em] text-[var(--w-mute)]">
          {m.world_segment_next_place({
            rank: rank - 1,
            seconds: ((projectedMs - target) / 1000).toFixed(1),
          })}
        </p>
      )}
    </div>
  );
}

/**
 * The finish: the time, the record if it is one, the rank rolling from
 * before to now, the Sparks it paid. Confetti for a record or the podium.
 * Gone after a few seconds
 */
export function SegmentResult({
  outcome,
  onDone,
}: {
  outcome: SegmentOutcome;
  onDone: () => void;
}) {
  const result = outcome.result || null;
  useEffect(() => {
    const timer = setTimeout(onDone, 8000);
    return () => clearTimeout(timer);
  }, [onDone, outcome.key]);
  const rank = useRolling(result?.rank ?? 0, result?.previousRank ? 1400 : 0);
  const shownRank =
    result?.previousRank && rank === 0 ? result.previousRank : rank;
  const record = result?.record ?? false;
  const podium = !!result && result.rank <= 3 && result.riders > 1;
  const gain =
    result?.previousBestMs != null && !record
      ? (outcome.timeMs - result.previousBestMs) / 1000
      : null;
  return (
    <div
      className={cn(
        'w-panel w-result-in relative grid w-[min(20em,44vw)] gap-[0.5em] overflow-hidden rounded-[1.1em] p-[0.9em]',
        record && 'ring-2 ring-[#4cffa9]',
      )}
      role="status"
    >
      {(record || podium) && <Confetti />}
      <div className="flex items-center justify-between gap-[0.6em]">
        <KindBadge placed={outcome.placed} />
        <span className="truncate text-[0.75em] font-semibold text-[var(--w-text-soft)]">
          {segmentName(outcome.placed)}
        </span>
      </div>
      <div className="flex items-end justify-between gap-[0.6em]">
        <span className="w-display text-[2.3em] leading-none font-bold tabular-nums">
          {formatSegmentTime(outcome.timeMs)}
        </span>
        <span className="text-[0.8em] text-[var(--w-mute)] tabular-nums">
          {outcome.avgPowerW} W
        </span>
      </div>
      {record ? (
        <p className="w-display w-record-pop text-[1.15em] font-bold text-[#4cffa9]">
          {result?.previousBestMs == null
            ? m.world_segment_first()
            : m.world_segment_new_record({
                seconds: (
                  (result.previousBestMs - outcome.timeMs) /
                  1000
                ).toFixed(1),
              })}
        </p>
      ) : (
        gain !== null && (
          <p className="text-[0.85em] text-[var(--w-text-soft)]">
            {m.world_segment_off_record({
              seconds: Math.max(0.1, gain).toFixed(1),
            })}
          </p>
        )
      )}
      {result ? (
        <div className="flex items-center justify-between gap-[0.6em]">
          <span className="text-[0.85em]">
            <span className="w-display text-[1.6em] font-bold text-[var(--w-mango)] tabular-nums">
              {shownRank}
            </span>
            <span className="text-[var(--w-mute)]"> / {result.riders}</span>
            {result.previousRank !== null &&
              result.rank < result.previousRank && (
                <span className="ml-[0.5em] font-bold text-[#4cffa9]">
                  ▲ {result.previousRank - result.rank}
                </span>
              )}
          </span>
          {result.sparksAwarded > 0 && (
            <span className="w-display w-record-pop flex items-center gap-[0.25em] font-bold text-[#4cffa9]">
              +{result.sparksAwarded}
              <SparkIcon />
            </span>
          )}
        </div>
      ) : (
        <p className="text-[0.75em] text-[var(--w-mute)]">
          {outcome.result === false
            ? m.world_segment_offline()
            : m.world_segment_sending()}
        </p>
      )}
    </div>
  );
}
