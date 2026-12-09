import type { SVGProps } from 'react';

/**
 * World's icons: drawn for the game screens on a 24 px grid, with thicker
 * strokes than the app's so they hold over the 3D scenery.
 */
type IconProps = SVGProps<SVGSVGElement>;

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

function Icon({ children, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden focusable="false" {...props}>
      {children}
    </svg>
  );
}

export const ArrowIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5 12h14M13 6l6 6-6 6" {...stroke} strokeWidth={2.4} />
  </Icon>
);
export const BackIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M19 12H5M11 6l-6 6 6 6" {...stroke} strokeWidth={2.4} />
  </Icon>
);
export const PlayIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />
  </Icon>
);
export const PauseIcon = (props: IconProps) => (
  <Icon {...props}>
    <rect x="6.5" y="5" width="4" height="14" rx="1.4" fill="currentColor" />
    <rect x="13.5" y="5" width="4" height="14" rx="1.4" fill="currentColor" />
  </Icon>
);
export const StopIcon = (props: IconProps) => (
  <Icon {...props}>
    <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" />
  </Icon>
);
export const GearIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      d="M10.3 3.2h3.4l.5 2.4 1.7 1 2.3-.8 1.7 2.9-1.8 1.6v2l1.8 1.6-1.7 2.9-2.3-.8-1.7 1-.5 2.4h-3.4l-.5-2.4-1.7-1-2.3.8-1.7-2.9 1.8-1.6v-2L4.1 8.7l1.7-2.9 2.3.8 1.7-1z"
      {...stroke}
    />
    <circle cx="12" cy="12" r="2.8" {...stroke} />
  </Icon>
);
export const CloseIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6 6l12 12M18 6 6 18" {...stroke} strokeWidth={2.4} />
  </Icon>
);
export const BikeIcon = (props: IconProps) => (
  <Icon {...props}>
    <g {...stroke}>
      <circle cx="5.5" cy="16.5" r="3.5" />
      <circle cx="18.5" cy="16.5" r="3.5" />
      <path d="M5.5 16.5 9 9h6l3.5 7.5M9 9l3 7.5h-3M12 6h3" />
    </g>
  </Icon>
);
export const BoltIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M13.5 2.5 5 13.5h6l-1 8 8.5-11H12.5z" {...stroke} />
  </Icon>
);
export const CrankIcon = (props: IconProps) => (
  <Icon {...props}>
    <g {...stroke}>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="2" />
      <path d="M13.5 13.5 18 18M16.5 19.5h4" />
    </g>
  </Icon>
);
export const HeartIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"
      {...stroke}
    />
    <path d="M4.5 12.5h4l1.5-2.5 2 5 1.5-2.5h6" {...stroke} strokeWidth={1.6} />
  </Icon>
);
export const CheckIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="m5 12.5 4.5 4.5L19 7.5" {...stroke} strokeWidth={2.6} />
  </Icon>
);
export const PlugIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5" {...stroke} />
  </Icon>
);
export const AlertIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 4 2.8 19.5h18.4z" {...stroke} />
    <path d="M12 10v4M12 17v.01" {...stroke} strokeWidth={2.4} />
  </Icon>
);
export const EyeIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"
      {...stroke}
    />
    <circle cx="12" cy="12" r="3" {...stroke} />
  </Icon>
);
export const SparkIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"
      {...stroke}
    />
  </Icon>
);
export const UserIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="12" cy="8" r="4" {...stroke} />
    <path d="M4 20.5c1.5-4 4.5-5.5 8-5.5s6.5 1.5 8 5.5" {...stroke} />
  </Icon>
);
export const SoundIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 9.5h4L13 5v14l-5-4.5H4z" {...stroke} />
    <path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11" {...stroke} />
  </Icon>
);
export const MinusIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6 12h12" {...stroke} strokeWidth={2.4} />
  </Icon>
);
export const PlusIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 6v12M6 12h12" {...stroke} strokeWidth={2.4} />
  </Icon>
);
export const ChevronLeftIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="m14.5 6-6 6 6 6" {...stroke} strokeWidth={2.4} />
  </Icon>
);
export const ChevronRightIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="m9.5 6 6 6-6 6" {...stroke} strokeWidth={2.4} />
  </Icon>
);
export const FlameIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      d="M12 21.5c-3.9 0-6.5-2.6-6.5-6.2 0-3.4 2.4-5.4 3.6-8.3.4 1.8 1.4 3 2.6 3.6-.2-3.3 1.2-6 3.6-8.1.3 3 1.4 4.7 2.6 6.4 1 1.5 1.6 3 1.6 5 0 4-3.2 7.6-7.5 7.6z"
      {...stroke}
    />
    <path
      d="M12 21.5c-1.7 0-3-1.3-3-3 0-1.8 1.6-2.7 2.3-4.4 1.6 1.1 3.7 2.4 3.7 4.5 0 1.6-1.3 2.9-3 2.9z"
      {...stroke}
    />
  </Icon>
);
export const MountainIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M2.5 19.5 9 8l3.6 6.2L15 10.5l6.5 9z" {...stroke} />
    <path d="m7.4 10.8 1.6 1.4 1.4-1.6" {...stroke} />
  </Icon>
);
export const ClockIcon = (props: IconProps) => (
  <Icon {...props}>
    <g {...stroke}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </g>
  </Icon>
);
export const RoadIcon = (props: IconProps) => (
  <Icon {...props}>
    <g {...stroke}>
      <path d="M8 3 4 21M16 3l4 18" />
      <path d="M12 4v3M12 10.5v3M12 17v3" />
    </g>
  </Icon>
);
export const CalendarIcon = (props: IconProps) => (
  <Icon {...props}>
    <g {...stroke}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
      <path d="m9 15 2 2 4-4" />
    </g>
  </Icon>
);
export const FlagIcon = (props: IconProps) => (
  <Icon {...props}>
    <g {...stroke}>
      <path d="M5 21V4" />
      <path d="M5 4.5c4-2 7 2 13 0v9c-6 2-9-2-13 0" />
    </g>
  </Icon>
);
export const LockIcon = (props: IconProps) => (
  <Icon {...props}>
    <g {...stroke}>
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </g>
  </Icon>
);
export const StarIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"
      {...stroke}
    />
  </Icon>
);
