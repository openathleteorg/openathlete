import { cn } from '@/utils/shadcn';

const SHARES = [0, 0.25, 0.5, 0.75, 1];

/** The labels under stacked charts: both ends and three steps between */
export function AxisTicks({
  view,
  format,
}: {
  view: [number, number];
  format: (value: number) => string;
}) {
  return (
    <div className="relative mt-1 h-4 text-[11px] tabular-nums text-muted-foreground">
      {SHARES.map((share, i) => {
        const inner = i > 0 && i < SHARES.length - 1;
        return (
          <span
            key={i}
            className={cn(
              'absolute top-0',
              i === 0 && 'left-0',
              i === SHARES.length - 1 && 'right-0',
              inner && '-translate-x-1/2',
            )}
            style={inner ? { left: `${share * 100}%` } : undefined}
          >
            {format(view[0] + share * (view[1] - view[0]))}
          </span>
        );
      })}
    </div>
  );
}
