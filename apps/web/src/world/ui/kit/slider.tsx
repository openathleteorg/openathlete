import { cn } from '@/utils/shadcn';
import type { CSSProperties, ComponentProps } from 'react';

/**
 * A native range input in World's colours: keyboard, touch and screen
 * readers work as everywhere else.
 */
export function Slider({
  value,
  min = 0,
  max = 100,
  step = 1,
  onValueChange,
  ticks,
  className,
  ...props
}: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onValueChange: (value: number) => void;
  /** Labels spread under the track, first at min, last at max */
  ticks?: string[];
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className={className}>
      <input
        type="range"
        className="w-slider"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--pct': `${pct}%` } as CSSProperties}
        onChange={(event) => onValueChange(Number(event.target.value))}
        {...props}
      />
      {ticks && (
        <div className={cn('w-ticks')} aria-hidden>
          {ticks.map((tick) => (
            <span key={tick}>{tick}</span>
          ))}
        </div>
      )}
    </div>
  );
}
