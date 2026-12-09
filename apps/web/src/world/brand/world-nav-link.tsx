import { useFeaturePaywall } from '@/components/supporter-perks/feature-paywall';
import {
  SidebarMenu,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { m } from '@/paraglide/messages';
import { WORLD_PATH } from '@/routes/paths';
import { Lock } from 'lucide-react';
import type { MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { Feature } from '@openathlete/shared';

import { WorldEvent, trackWorld } from '../analytics';
import { riseCurtain } from './curtain';
import { useWorldEntry } from './use-world-entry';
import './world-brand.css';
import { WorldLogo } from './world-logo';

/**
 * World in the sidebar, to ride without a session: the navigation's only
 * dark item, so it reads as a door rather than a page.
 */
export function WorldNavLink() {
  const navigate = useNavigate();
  const { state, isMobile, setOpenMobile } = useSidebar();
  const collapsed = state === 'collapsed' && !isMobile;
  const entry = useWorldEntry();
  const paywall = useFeaturePaywall();
  if (!entry.shown) return null;

  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
      return;
    event.preventDefault();
    if (isMobile) setOpenMobile(false);
    trackWorld(WorldEvent.entry_clicked, {
      place: 'sidebar',
      locked: entry.locked,
    });
    if (entry.locked) {
      paywall.open(Feature.WORLD, 'sidebar');
      return;
    }
    riseCurtain(event.currentTarget, () => navigate(WORLD_PATH));
  };

  const link = (
    <Link
      to={WORLD_PATH}
      onClick={open}
      className="w-nav"
      data-collapsed={collapsed || undefined}
      aria-label={m.world_title()}
      data-world-nav
    >
      {collapsed ? (
        <WorldLogo variant="mark" className="w-5" decorative />
      ) : (
        <>
          <WorldLogo variant="wordmark" className="w-16" decorative />
          <span className="ml-auto inline-flex items-center gap-1">
            {entry.locked && (
              <Lock
                role="img"
                aria-label={m.feature_lock_label()}
                data-supporter-lock
                className="size-3"
              />
            )}
            {m.world_beta()}
          </span>
        </>
      )}
    </Link>
  );

  return (
    <SidebarMenu className="px-2 pt-3">
      <SidebarMenuItem>
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>{link}</TooltipTrigger>
            <TooltipContent side="right">{m.world_title()}</TooltipContent>
          </Tooltip>
        ) : (
          link
        )}
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
