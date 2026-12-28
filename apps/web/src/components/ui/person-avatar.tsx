import { cn } from '@/utils/shadcn';

import { Avatar, AvatarFallback } from './avatar';

/** Chart colours, softened: a face for people who gave no picture */
const TONES = [
  'bg-chart-1/15 text-chart-1',
  'bg-chart-2/15 text-chart-2',
  'bg-chart-3/15 text-chart-3',
  'bg-chart-5/15 text-chart-5',
  'bg-chart-6/15 text-chart-6',
];

interface P {
  name: string;
  /** The same person keeps the same colour everywhere */
  seed: number;
  className?: string;
}

export function PersonAvatar({ name, seed, className }: P) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : '']
    .map((word) => word?.[0] ?? '')
    .join('')
    .toUpperCase();
  return (
    <Avatar aria-hidden className={cn('size-11', className)}>
      <AvatarFallback
        className={cn('text-sm font-semibold', TONES[seed % TONES.length])}
      >
        {initials}
      </AvatarFallback>
    </Avatar>
  );
}
