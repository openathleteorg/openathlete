import { cn } from '@/utils/shadcn';
import type { CSSProperties } from 'react';

import { WORLD_MARK, WORLD_NAME, WORLD_WORD } from './world-logo-paths';

/** The four echoes behind the logo, the farthest first */
const ECHOES = [
  { fill: '#4CFFA9', opacity: 0.6, step: 4 },
  { fill: '#FF8C5C', opacity: 0.7, step: 3 },
  { fill: '#D078F7', opacity: 0.8, step: 2 },
  { fill: '#6EC1FC', opacity: 0.9, step: 1 },
];

function Echoes({
  href,
  origin,
  degrees,
}: {
  href: string;
  origin: string;
  /** How far one echo turns from the next */
  degrees: number;
}) {
  return ECHOES.map((echo) => (
    <use
      key={echo.fill}
      href={href}
      className="world-logo-echo"
      fill={echo.fill}
      fillOpacity={echo.opacity}
      style={
        {
          '--r': `${-degrees * echo.step}deg`,
          '--d': `${echo.step * 0.07}s`,
          transformOrigin: origin,
        } as CSSProperties
      }
    />
  ));
}

/**
 * The OpenAthlete World logo, drawn inline so its echoes can move: they fan
 * out when the page opens, breathe slowly, and open wider under the pointer.
 * `id` keeps the outlines apart when the logo is on the page twice.
 */
export function WorldLogo({
  id = 'world-logo',
  className,
}: {
  id?: string;
  className?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="-8 -4 376 124"
      role="img"
      aria-label="OpenAthlete World"
      className={cn('world-logo', className)}
    >
      <defs>
        <path id={`${id}-mark`} d={WORLD_MARK} />
        <path id={`${id}-word`} d={WORLD_WORD} />
      </defs>
      <Echoes href={`#${id}-mark`} origin="134.32px 29.13px" degrees={2} />
      <use href={`#${id}-mark`} fill="#fff" />
      <path d={WORLD_NAME} fill="#fff" />
      <Echoes href={`#${id}-word`} origin="335.35px 50.05px" degrees={0.9} />
      <use href={`#${id}-word`} fill="#fff" />
    </svg>
  );
}
