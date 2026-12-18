import { cn } from '@/utils/shadcn';
import { StatusTone, statusToneClass } from '@/utils/status-tone';
import {
  AlertTriangle,
  CircleCheck,
  CircleHelp,
  Eye,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';

export type { StatusTone };

const ICON: Record<StatusTone, LucideIcon> = {
  ok: CircleCheck,
  watch: Eye,
  alert: AlertTriangle,
  unknown: CircleHelp,
};

/**
 * A state as a pill: icon, colour and words together, so it never rests on
 * colour alone.
 */
export function StatusBadge({
  tone,
  children,
  label,
  className,
  muted,
}: {
  tone: StatusTone;
  children: ReactNode;
  /** Full sentence for screen readers when the pill is short */
  label?: string;
  className?: string;
  /** Seen by the coach: kept, but faded */
  muted?: boolean;
}) {
  const Icon = ICON[tone];
  return (
    <span
      data-status={tone}
      aria-label={label}
      className={cn(
        'inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        statusToneClass[tone],
        muted && 'opacity-60',
        className,
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {children}
    </span>
  );
}
