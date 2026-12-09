import { cn } from '@/utils/shadcn';

import stackedAnimated from './assets/openathlete-world-dark-animated.svg?url';
import stacked from './assets/openathlete-world-dark.svg?url';
import horizontal from './assets/openathlete-world-horizontal-dark.svg?url';
import mark from './assets/world-mark-dark.svg?url';
import wordmarkDark from './assets/world-wordmark-dark.svg?url';
import wordmarkLight from './assets/world-wordmark-light.svg?url';

const SOURCES = {
  stacked,
  /** Its echoes open once, when shown: the loading screen */
  'stacked-animated': stackedAnimated,
  horizontal,
  wordmark: wordmarkDark,
  /** For light backgrounds: the calendar's marker */
  'wordmark-light': wordmarkLight,
  /** The mountain alone, for a collapsed sidebar */
  mark,
} as const;

/**
 * The OpenAthlete World logo. Files rather than inline SVG: they are cached,
 * and the app's pages that show a logo do not pull in the World chunk.
 */
export function WorldLogo({
  variant,
  className,
  decorative = false,
}: {
  variant: keyof typeof SOURCES;
  className?: string;
  /** Next to a text that already says "OpenAthlete World" */
  decorative?: boolean;
}) {
  return (
    <img
      src={SOURCES[variant]}
      alt={
        decorative
          ? ''
          : variant.startsWith('wordmark')
            ? 'World'
            : 'OpenAthlete World'
      }
      className={cn('block h-auto select-none', className)}
      draggable={false}
    />
  );
}
