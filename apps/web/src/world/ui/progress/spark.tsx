import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { useEffect, useRef, useState } from 'react';

import { useRolling } from './use-rolling';

/**
 * A Spark: World's currency, earned by effort. Drawn as a four-pointed
 * star in the logo's mint to sky, a little glint at its heart
 */
export function SparkIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn('size-[1em]', className)}
      aria-hidden
    >
      <defs>
        <linearGradient id="w-spark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4cffa9" />
          <stop offset="1" stopColor="#6ec1fc" />
        </linearGradient>
      </defs>
      <path
        d="M12 1.5 C13 8 16 11 22.5 12 C16 13 13 16 12 22.5 C11 16 8 13 1.5 12 C8 11 11 8 12 1.5 Z"
        fill="url(#w-spark)"
      />
      <circle cx="12" cy="12" r="2.2" fill="#fff" opacity="0.85" />
    </svg>
  );
}

/** An amount of Sparks, the icon before it */
export function Sparks({
  amount,
  className,
}: {
  amount: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-[0.3em] font-semibold tabular-nums',
        className,
      )}
    >
      <SparkIcon />
      {amount.toLocaleString()}
      <span className="sr-only">{m.world_sparks()}</span>
    </span>
  );
}

/**
 * The ride's Sparks in the HUD: the balance rolling up as they are earned,
 * a "+n" floating off for each one, the rate now. Small and to the side:
 * the effort is the rider's, not the counter's
 */
export function SparksTicker({
  balance,
  earned,
  rate,
}: {
  /** The wallet with this ride's Sparks in it */
  balance: number;
  /** Earned this ride */
  earned: number;
  /** A minute, at the power now */
  rate: number;
}) {
  const shown = useRolling(balance);
  const [pops, setPops] = useState<{ id: number; amount: number }[]>([]);
  const last = useRef(earned);
  useEffect(() => {
    const gained = earned - last.current;
    last.current = earned;
    if (gained <= 0) return;
    const id = performance.now();
    setPops((list) => [...list.slice(-3), { id, amount: gained }]);
    const timer = setTimeout(
      () => setPops((list) => list.filter((p) => p.id !== id)),
      1100,
    );
    return () => clearTimeout(timer);
  }, [earned]);
  return (
    <div
      className="w-panel relative flex items-center gap-[0.6em] rounded-full px-[0.8em] py-[0.35em]"
      aria-label={`${m.world_sparks()} ${balance}`}
    >
      <span className="w-display flex items-center gap-[0.35em] text-[1.1em] font-bold tabular-nums">
        <SparkIcon className="w-spark-spin size-[1.15em]" />
        {shown.toLocaleString()}
      </span>
      <span className="text-[0.72em] font-semibold text-[var(--w-mint)] tabular-nums">
        {m.world_sparks_rate({ rate: rate.toFixed(1) })}
      </span>
      {pops.map((pop) => (
        <span
          key={pop.id}
          className="w-spark-pop w-display pointer-events-none absolute top-0 left-[1.6em] text-[0.9em] font-bold text-[var(--w-mint)]"
          aria-hidden
        >
          +{pop.amount}
        </span>
      ))}
    </div>
  );
}
