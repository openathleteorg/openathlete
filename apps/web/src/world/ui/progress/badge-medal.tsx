import { cn } from '@/utils/shadcn';
import { useId } from 'react';

import type { RouteDefinition } from '../../island/routes';

/** Each kind of route's colours and sign */
const KIND: Record<
  RouteDefinition['kind'],
  { light: string; deep: string; sign: string }
> = {
  // A wave: the flat roads by the sea
  flat: {
    light: '#6ec1fc',
    deep: '#2f6fb8',
    sign: 'M-9 2 q4.5 -6 9 0 t9 0',
  },
  // Rolling hills
  rolling: {
    light: '#4cffa9',
    deep: '#1f9f69',
    sign: 'M-11 5 q5 -10 10 -3 q4 -8 12 3',
  },
  // A peak and its snow
  climb: {
    light: '#ffd166',
    deep: '#d88a1c',
    sign: 'M-10 6 L-2 -7 L3 0 L6 -4 L11 6 Z M-4.5 -3 L-2 -7 L0.5 -3.4 Z',
  },
  // Three peaks: the big days
  epic: {
    light: '#ff6b81',
    deep: '#c13a58',
    sign: 'M-12 6 L-6 -3 L-2 2 L3 -8 L8 1 L12 6 Z',
  },
  // Gravel: a track of stones
  gravel: {
    light: '#c6cdeb',
    deep: '#6b76ae',
    sign: 'M-8 4 a2 2 0 1 0 0.1 0 M-1 -1 a2.4 2.4 0 1 0 0.1 0 M7 3 a1.8 1.8 0 1 0 0.1 0 M3 -6 a1.5 1.5 0 1 0 0.1 0',
  },
};

/**
 * A route's badge: a medal in its kind's colours, its sign at the heart,
 * the logo's four-colour echo under it, two ribbon tails. Greyed until won
 */
export function BadgeMedal({
  kind,
  won,
  className,
}: {
  kind: RouteDefinition['kind'];
  won: boolean;
  className?: string;
}) {
  const id = useId().replace(/:/g, '');
  const look = KIND[kind];
  const light = won ? look.light : '#3a4580';
  const deep = won ? look.deep : '#1e2a66';
  return (
    <svg
      viewBox="-30 -34 60 70"
      className={cn('block', !won && 'opacity-70', className)}
      aria-hidden
    >
      <defs>
        <linearGradient id={`${id}-face`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor={light} />
          <stop offset="1" stopColor={deep} />
        </linearGradient>
        <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0.35" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="0.65" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}-clip`}>
          <path d="M0 -26 L22.5 -13 L22.5 13 L0 26 L-22.5 13 L-22.5 -13 Z" />
        </clipPath>
      </defs>
      {/* The ribbon tails */}
      <path
        d="M-12 14 L-17 34 L-10 30 L-5 35 L-1 18 Z"
        fill={won ? '#13205f' : '#1e2a66'}
      />
      <path
        d="M12 14 L17 34 L10 30 L5 35 L1 18 Z"
        fill={won ? '#17236a' : '#1e2a66'}
      />
      {/* The logo's echo: four layers down and to the left */}
      {won &&
        ['#6ec1fc', '#d078f7', '#ff8c5c', '#4cffa9'].map((colour, i) => (
          <path
            key={colour}
            d="M0 -26 L22.5 -13 L22.5 13 L0 26 L-22.5 13 L-22.5 -13 Z"
            fill={colour}
            transform={`translate(${-(i + 1) * 1.1} ${(i + 1) * 1.6})`}
            opacity={0.9 - i * 0.12}
          />
        ))}
      <path
        d="M0 -26 L22.5 -13 L22.5 13 L0 26 L-22.5 13 L-22.5 -13 Z"
        fill={`url(#${id}-face)`}
        stroke="#fff"
        strokeOpacity={won ? 0.5 : 0.15}
        strokeWidth={1.4}
      />
      <circle r={15} fill="#050c34" opacity={won ? 0.55 : 0.4} />
      <path
        d={look.sign}
        fill={
          kind === 'flat' || kind === 'rolling'
            ? 'none'
            : won
              ? '#fff'
              : '#6b76ae'
        }
        stroke={won ? '#fff' : '#6b76ae'}
        strokeWidth={kind === 'flat' || kind === 'rolling' ? 2.6 : 0.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* A glint sweeping across, once won */}
      {won && (
        <g clipPath={`url(#${id}-clip)`}>
          <rect
            className="w-medal-shine"
            x="-60"
            y="-30"
            width="60"
            height="60"
            fill={`url(#${id}-shine)`}
          />
        </g>
      )}
    </svg>
  );
}
