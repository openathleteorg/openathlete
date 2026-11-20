import { useWorldProgressQuery } from '@/api/world/world.hooks';
import { m } from '@/paraglide/messages';

import type { RouteDefinition } from '../../island/routes';
import { nextGoal } from '../../progress/shop';
import { WorldButton } from '../kit';
import { BadgeMedal } from './badge-medal';
import { Confetti } from './celebrations';
import { itemName } from './item-labels';
import { ItemThumb } from './item-thumb';
import { formatSegmentTime, segmentName } from './segment-name';
import { SparkIcon } from './spark';
import type { RideProgressSummary } from './use-ride-progress';
import { useRolling } from './use-rolling';

/**
 * What the ride earned, in the summary: the Sparks rolling up from zero,
 * the records set, the badge if one was won, and how close the next thing
 * to buy now is, with the way to the shop when it is within reach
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
  const goal = wallet ? nextGoal(new Set(wallet.owned)) : null;
  const balance = wallet?.sparks ?? 0;
  const share = goal ? Math.min(1, balance / goal.price) : 0;
  const records = progress.records;
  return (
    <section
      className="relative mb-6 grid gap-3 rounded-[18px] bg-[var(--w-surface)] p-4"
      aria-label={m.world_summary_sparks()}
      data-world-earnings
    >
      {(progress.badge || records.length > 0) && <Confetti count={22} />}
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
