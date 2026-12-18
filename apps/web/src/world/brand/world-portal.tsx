import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import type { MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { WorldEvent, trackWorld } from '../analytics';
import preview from './assets/world-preview.webp';
import { riseCurtain } from './curtain';
import './world-brand.css';
import { WorldLogo } from './world-logo';

const ArrowIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
    <path
      d="M5 12h14M13 6l6 6-6 6"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * The door to World inside OpenAthlete: a night-blue panel with the logo
 * and a glimpse of the world. Where the browser cannot reach a trainer it
 * stays visible, says where World works, and does not open.
 */
export function WorldPortal({
  to,
  meta,
  available,
  className,
  ...data
}: {
  to: string;
  /** What this door opens: a session, a free ride */
  meta: string;
  /** False where Web Bluetooth is missing */
  available: boolean;
  className?: string;
  [data: `data-${string}`]: boolean | string | undefined;
}) {
  const navigate = useNavigate();
  const body = (
    <>
      <span
        className="w-portal-art"
        style={{ backgroundImage: `url(${preview})` }}
        aria-hidden
      />
      <span className="relative grid min-w-0">
        <WorldLogo variant="horizontal" className="w-[min(210px,52vw)]" />
        <span className="w-portal-meta">
          {available ? meta : m.world_portal_unavailable()}
        </span>
      </span>
      <span className="w-portal-go" aria-hidden>
        <ArrowIcon />
      </span>
    </>
  );

  if (!available)
    return (
      <div className={cn('w-portal', className)} aria-disabled="true" {...data}>
        {body}
      </div>
    );

  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    // A new tab or window: let the browser do it
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
      return;
    event.preventDefault();
    trackWorld(WorldEvent.entry_clicked, {
      place: to.includes('event=') ? 'session_portal' : 'portal',
    });
    riseCurtain(event.currentTarget, () => navigate(to));
  };

  return (
    <Link
      to={to}
      onClick={open}
      className={cn('w-portal', className)}
      aria-label={`${m.world_title()} · ${meta}`}
      {...data}
    >
      {body}
    </Link>
  );
}
