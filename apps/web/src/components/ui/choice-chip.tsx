import { cn } from '@/utils/shadcn';
import { type ReactNode } from 'react';

/** A small answer among several, single or multiple choice */
export function ChoiceChip({
  label,
  icon,
  selected,
  onToggle,
}: {
  label: string;
  icon?: ReactNode;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onToggle}
      className={cn(
        'inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] px-4 text-sm font-medium transition active:scale-95',
        'focus-visible:ring-ring/50 outline-none focus-visible:ring-[3px]',
        selected
          ? 'border-primary bg-primary text-primary-foreground [&_img]:invert dark:[&_img]:invert-0'
          : 'border-border bg-background hover:border-ring',
      )}
    >
      {icon}
      {label}
    </button>
  );
}
