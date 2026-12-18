import { cn } from '@/utils/shadcn';
import type { ComponentProps } from 'react';

import { type PowerZone, zoneColor } from '../../workout/zones';

export type ChipTone =
  'neutral' | 'mint' | 'sky' | 'mango' | 'rose' | 'solid' | 'panel';

/** A state at a glance: ERG, SIM, reconnecting, a zone */
export function Chip({
  tone = 'neutral',
  zone,
  dot = false,
  className,
  style,
  children,
  ...props
}: ComponentProps<'span'> & {
  tone?: ChipTone;
  /** A power zone: its colour, night-blue text */
  zone?: PowerZone;
  /** A leading dot, in the chip's colour */
  dot?: boolean;
}) {
  return (
    <span
      className={cn('w-chip', className)}
      data-tone={tone === 'neutral' || zone ? undefined : tone}
      data-zone={zone}
      style={zone ? { background: zoneColor(zone), ...style } : style}
      {...props}
    >
      {dot && <i aria-hidden />}
      {children}
    </span>
  );
}
