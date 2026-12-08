import { m } from '@/paraglide/messages';
import { WORLD_PATH, worldPath } from '@/routes/paths';
import type { MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { WorldEvent, trackWorld } from '../analytics';
import preview from './assets/world-preview.webp';
import { riseCurtain } from './curtain';
import './world-brand.css';
import { WorldLogo } from './world-logo';

/**
 * Today's bike session, offered in World: the session in one tap, or a free
 * ride. A still of the world, no 3D on the dashboard.
 */
export function WorldTodayCard({
  session,
}: {
  session: { eventId: number; name: string };
}) {
  const navigate = useNavigate();
  const open = (to: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
      return;
    event.preventDefault();
    trackWorld(WorldEvent.entry_clicked, { place: 'today_card' });
    const card = event.currentTarget.closest<HTMLElement>('.w-door');
    riseCurtain(card ?? event.currentTarget, () => navigate(to));
  };
  return (
    <section className="w-door" aria-label={m.world_title()} data-world-today>
      <span
        className="w-portal-art"
        style={{ backgroundImage: `url(${preview})` }}
        aria-hidden
      />
      <WorldLogo variant="horizontal" className="relative w-[200px]" />
      <div className="relative flex flex-wrap gap-2.5">
        <Link
          to={worldPath(session.eventId)}
          onClick={open(worldPath(session.eventId))}
          className="w-door-btn"
        >
          <span className="max-w-[16ch] truncate">{session.name}</span>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
            <path
              d="M5 12h14M13 6l6 6-6 6"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Link>
        <Link
          to={WORLD_PATH}
          onClick={open(WORLD_PATH)}
          className="w-door-btn"
          data-variant="secondary"
        >
          {m.world_free_ride()}
        </Link>
      </div>
    </section>
  );
}
