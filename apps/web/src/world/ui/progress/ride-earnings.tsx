import { useWorldProgressQuery } from '@/api/world/world.hooks';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { cn } from '@/utils/shadcn';
import { useEffect, useState } from 'react';

import { levelOf } from '@openathlete/shared';

import type { RouteDefinition } from '../../island/routes';
import { nextGoal } from '../../progress/shop';
import { WorldButton } from '../kit';
import { FlameIcon } from '../kit/icons';
import { BadgeMedal } from './badge-medal';
import { Confetti } from './celebrations';
import { CHALLENGE_LOOK, challengeLabel } from './challenge-look';
import { itemName } from './item-labels';
import { ItemThumb } from './item-thumb';
import { formatSegmentTime, segmentName } from './segment-name';
import { SparkIcon } from './spark';
import type { RideProgressSummary } from './use-ride-progress';
import { useRolling } from './use-rolling';
import { LevelRing } from './week-progress';

/**
 * What the ride earned, in the summary: the Sparks rolling up from zero,
 * the records set, the badge if one was won, the week's goals reached,
 * the level's bar moving, and how close the next thing to buy now is,
 * with the way to the shop when it is within reach
 */
export function RideEarnings({
  progress,
  kind,
  onShop,
}: {
  progress: RideProgressSummary;
  kind: RouteDefinition['kind'];
  onShop: () => void;
}) {
  const { data: wallet } = useWorldProgressQuery();
  const sparks = useRolling(Math.round(progress.sparks), 1400);
  const goal = wallet
    ? nextGoal(new Set(wallet.owned), wallet.level.level)
    : null;
  const balance = wallet?.sparks ?? 0;
  const share = goal ? Math.min(1, balance / goal.price) : 0;
  const records = progress.records;
  const won = progress.badge || records.length > 0 || progress.goals.length > 0;
  return (
    <section
      className="relative mb-6 grid gap-3 rounded-[18px] bg-[var(--w-surface)] p-4"
      aria-label={m.world_summary_sparks()}
      data-world-earnings
    >
      {won && <Confetti count={22} />}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div>
          <p className="w-label text-[var(--w-mute)]">
            {m.world_summary_sparks()}
          </p>
          <p className="w-display flex items-center gap-1.5 text-[30px] leading-tight font-bold text-[var(--w-mint)] tabular-nums">
            +{sparks.toLocaleString()}
            <SparkIcon className="w-spark-spin size-[0.9em]" />
          </p>
        </div>
        {progress.badge && (
          <div className="flex items-center gap-2">
            <BadgeMedal kind={kind} won className="w-12" />
            <span className="w-display text-[15px] font-bold text-[var(--w-mango)]">
              {m.world_summary_badge()}
            </span>
          </div>
        )}
        {progress.goals.length > 0 && (
          <ul className="grid gap-1">
            {progress.goals.map((done) => (
              <li
                key={done.id}
                className="flex items-center gap-1.5 text-[13px] font-semibold"
              >
                <span
                  className="size-4 [&>svg]:size-full"
                  style={{
                    color:
                      done.kind === 'week'
                        ? 'var(--w-mango)'
                        : CHALLENGE_LOOK[done.kind].color,
                  }}
                >
                  {done.kind === 'week' ? (
                    <FlameIcon />
                  ) : (
                    CHALLENGE_LOOK[done.kind].icon
                  )}
                </span>
                {done.kind === 'week'
                  ? m.world_week_goal_done()
                  : challengeLabel(done.kind, done.target)}
                <span className="text-[var(--w-mint)] tabular-nums">
                  +{done.sparks}
                </span>
              </li>
            ))}
          </ul>
        )}
        {records.length > 0 && (
          <div className="min-w-0">
            <p className="w-display text-[15px] font-bold text-[var(--w-mint)]">
              {records.length === 1
                ? m.world_summary_record()
                : m.world_summary_records({ count: records.length })}
            </p>
            <ul className="text-[12.5px] text-[var(--w-text-soft)]">
              {records.slice(0, 4).map((record) => (
                <li key={record.key} className="truncate tabular-nums">
                  {segmentName(record.placed)} ·{' '}
                  {formatSegmentTime(record.timeMs)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {progress.lifetimeAfter !== null && (
        <LevelBar
          before={progress.lifetimeBefore ?? progress.lifetimeAfter}
          after={progress.lifetimeAfter}
        />
      )}
      {goal && (
        <div className="flex items-center gap-3 border-t border-[var(--w-line)] pt-3">
          <ItemThumb item={goal} />
          <div className="grid min-w-0 flex-1 gap-1">
            <span className="flex items-baseline justify-between gap-2 text-[12.5px]">
              <span className="truncate font-semibold">{itemName(goal)}</span>
              <span className="shrink-0 text-[var(--w-mute)] tabular-nums">
                {Math.min(balance, goal.price).toLocaleString()} /{' '}
                {goal.price.toLocaleString()}
              </span>
            </span>
            <span
              className="relative h-2 overflow-hidden rounded-full bg-[rgb(238_242_255/0.12)]"
              aria-hidden
            >
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#4cffa9] to-[#6ec1fc] transition-[width] duration-1000"
                style={{ width: `${share * 100}%` }}
              />
            </span>
          </div>
          {balance >= goal.price && (
            <WorldButton size="sm" onClick={onShop}>
              {m.world_summary_shop()}
            </WorldButton>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * The level's bar: what the ride added drawn brighter on what was there,
 * filling from where it stood (a level crossed starts the bar again)
 */
function LevelBar({ before, after }: { before: number; after: number }) {
  const start = levelOf(before);
  const end = levelOf(after);
  const up = end.level > start.level;
  const span = end.next === null ? 1 : end.next - end.floor;
  const from = up ? 0 : (before - end.floor) / span;
  const to = end.next === null ? 1 : (after - end.floor) / span;
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setGrown(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="flex items-center gap-3 border-t border-[var(--w-line)] pt-3">
      <LevelRing level={end} lifetime={after} className="size-11" />
      <div className="grid min-w-0 flex-1 gap-1">
        <span className="flex items-baseline justify-between gap-2 text-[12.5px]">
          <span
            className={cn(
              'font-semibold',
              up && 'w-display text-[var(--w-sun)]',
            )}
          >
            {up
              ? m.world_level_up()
              : m.world_level_label({ level: end.level })}
          </span>
          <span className="shrink-0 text-[var(--w-mute)] tabular-nums">
            {end.next === null
              ? m.world_level_max()
              : m.world_level_next({
                  sparks: Math.max(0, end.next - after).toLocaleString(
                    getLocale(),
                  ),
                  level: end.level + 1,
                })}
          </span>
        </span>
        <span
          className="relative h-2 overflow-hidden rounded-full bg-[rgb(238_242_255/0.12)]"
          aria-hidden
        >
          <span
            className="absolute inset-y-0 left-0 rounded-full bg-[rgb(255_209_102/0.45)]"
            style={{ width: `${Math.max(0, from) * 100}%` }}
          />
          <span
            className="absolute inset-y-0 rounded-full bg-gradient-to-r from-[#ffd166] to-[#ff8c5c] transition-[width] delay-300 duration-1000"
            style={{
              left: `${Math.max(0, from) * 100}%`,
              width: `${grown ? Math.max(0, Math.min(1, to) - Math.max(0, from)) * 100 : 0}%`,
            }}
          />
        </span>
      </div>
    </div>
  );
}
