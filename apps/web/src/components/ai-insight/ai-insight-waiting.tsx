import { Skeleton } from '@/components/ui/skeleton';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { Check, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';

/** When each step starts, in seconds: the pace of a usual answer */
const STEP_STARTS = [0, 3, 9];

/**
 * The wait for an AI answer: what is happening, step by step, the shape of
 * what is coming, and the promise that leaving loses nothing.
 */
export function AiInsightWaiting({
  steps,
  lines = 3,
  className,
}: {
  /** What the AI is doing, in order; the last one lasts until the answer */
  steps: string[];
  /** Skeleton lines, about the size of the result */
  lines?: number;
  className?: string;
}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const active = Math.min(
    steps.length - 1,
    STEP_STARTS.filter((start) => seconds >= start).length - 1,
  );

  return (
    <div
      className={cn('space-y-3', className)}
      role="status"
      aria-live="polite"
      data-ai-insight-waiting
    >
      <ol className="space-y-1.5 text-sm">
        {steps.map((step, index) => (
          <li
            key={step}
            className={cn(
              'flex items-center gap-2',
              index > active && 'text-muted-foreground/60',
              index < active && 'text-muted-foreground',
            )}
          >
            {index < active ? (
              <Check aria-hidden className="size-4 shrink-0" />
            ) : index === active ? (
              <Loader2 aria-hidden className="size-4 shrink-0 animate-spin" />
            ) : (
              <span aria-hidden className="size-4 shrink-0" />
            )}
            {step}
          </li>
        ))}
      </ol>
      <div aria-hidden className="space-y-2">
        {Array.from({ length: lines }).map((_, index) => (
          <Skeleton
            key={index}
            className={cn('h-4', index === lines - 1 ? 'w-2/3' : 'w-full')}
          />
        ))}
      </div>
      <p className="text-xs text-pretty text-muted-foreground">
        {seconds >= 20 ? m.ai_insight_wait_long() : m.ai_insight_wait_leave()}
      </p>
    </div>
  );
}
