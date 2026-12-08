import { cn } from '@/utils/shadcn';
import type { ReactNode } from 'react';

/** A coloured square holding an icon: a sensor, a notice */
export function IconTile({
  color,
  size = 'md',
  className,
  children,
}: {
  /** A World colour, as a CSS value: var(--w-mint) */
  color: string;
  size?: 'sm' | 'md';
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn('w-tile', className)}
      data-size={size === 'md' ? undefined : size}
      style={{ background: color }}
      aria-hidden
    >
      {children}
    </span>
  );
}
