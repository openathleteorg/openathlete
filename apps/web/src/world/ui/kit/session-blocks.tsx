import { cn } from '@/utils/shadcn';
import { useMemo } from 'react';

import type { ErgInterval, ErgPlan } from '../../workout/erg-plan';
import { powerZone, zoneColor } from '../../workout/zones';

/** Untimed intervals get a minute's width, so they show */
const UNTIMED_S = 60;

const width = (interval: ErgInterval) =>
  interval.end.type === 'time' ? interval.end.seconds : UNTIMED_S;

const meanWatts = (interval: ErgInterval) =>
  interval.target.kind === 'power'
    ? (interval.target.startW + interval.target.endW) / 2
    : null;

/**
 * The session as a row of blocks: height is power, width is duration,
 * colour is the zone. Done blocks fade; a white line marks now.
 */
export function SessionBlocks({
  plan,
  ftpW,
  index = -1,
  progress = 0,
  className,
}: {
  plan: ErgPlan;
  /** Colours the blocks by zone; sky blue without it */
  ftpW: number | null;
  /** The interval under way; -1 before the start, past the end when done */
  index?: number;
  /** Through the current interval, 0 to 1 */
  progress?: number;
  className?: string;
}) {
  const blocks = useMemo(() => {
    const top = Math.max(
      1,
      ...plan.intervals.map((interval) => meanWatts(interval) ?? 0),
    );
    return plan.intervals.map((interval) => {
      const watts = meanWatts(interval);
      return {
        key: interval.key,
        grow: width(interval),
        // A floor, so a recovery still reads as a block
        height: watts === null ? 18 : 18 + (watts / top) * 82,
        color:
          watts === null
            ? 'var(--w-line)'
            : ftpW
              ? zoneColor(powerZone(watts, ftpW))
              : 'var(--w-sky)',
      };
    });
  }, [plan, ftpW]);
  const total = blocks.reduce((sum, block) => sum + block.grow, 0);
  const cursor =
    index < 0
      ? null
      : index >= blocks.length
        ? 100
        : ((blocks.slice(0, index).reduce((sum, b) => sum + b.grow, 0) +
            blocks[index].grow * progress) /
            total) *
          100;

  return (
    <div className={cn('w-blocks', className)} aria-hidden>
      {blocks.map((block, i) => (
        <i
          key={block.key}
          data-done={i < index || undefined}
          style={{
            flexGrow: block.grow,
            height: `${block.height}%`,
            color: block.color,
          }}
        />
      ))}
      {cursor !== null && <span style={{ left: `${cursor}%` }} />}
    </div>
  );
}
