import { SOCIAL_LINKS } from '@/config';
import { m } from '@/paraglide/messages';
import type { ComponentType, SVGProps } from 'react';

import type { SocialAccountId } from '@openathlete/shared';

import { DiscordIcon, GithubIcon, InstagramIcon, YoutubeIcon } from './icons';
import { TrackedLink } from './tracked-link';

const ICONS: Record<SocialAccountId, ComponentType<SVGProps<SVGSVGElement>>> = {
  youtube: YoutubeIcon,
  instagram: InstagramIcon,
  discord: DiscordIcon,
  github: GithubIcon,
};

/**
 * The project's accounts as a row of round icons. `rel="me"` tells the
 * profiles that link back here that they belong to the same project.
 */
export function SocialLinks({
  placement,
  className = 'grid size-9 place-items-center rounded-full border border-white/15 text-white/80 hover:border-white/35 hover:text-white',
}: {
  placement: string;
  className?: string;
}) {
  return (
    <>
      {SOCIAL_LINKS.map(({ id, name, url }) => {
        const Icon = ICONS[id];
        return (
          <TrackedLink
            key={id}
            href={url}
            event="cta_clicked"
            properties={{ placement, cta: id }}
            rel="me noopener"
            aria-label={m.site_social_label({ network: name })}
            title={name}
            className={className}
          >
            <Icon className="size-4" />
          </TrackedLink>
        );
      })}
    </>
  );
}

/** "Follow the project" and the icons, for pages on a light background */
export function FollowProject({
  placement,
  className,
}: {
  placement: string;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className ?? ''}`}>
      <span className="mr-1 text-sm text-muted-foreground">
        {m.site_follow_project()}
      </span>
      <SocialLinks
        placement={placement}
        className="grid size-9 place-items-center rounded-full border border-border text-ink-soft hover:border-ink/30 hover:text-ink"
      />
    </div>
  );
}
