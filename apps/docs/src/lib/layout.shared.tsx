import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import { Instagram, Youtube } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";

// The project's accounts, as in PROJECT_LINKS of libs/shared: the docs are
// outside the workspace and cannot import it
const GITHUB_URL = "https://github.com/openathleteorg/openathlete";
const DISCORD_URL = "https://discord.gg/j4PP6tDwuP";
const YOUTUBE_URL = "https://www.youtube.com/@openathlete";
const INSTAGRAM_URL = "https://www.instagram.com/openathleteorg/";

function DiscordIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M20.32 4.37A19.8 19.8 0 0 0 15.4 2.8a13.6 13.6 0 0 0-.63 1.29 18.4 18.4 0 0 0-5.5 0A13 13 0 0 0 8.64 2.8a19.7 19.7 0 0 0-4.93 1.57C.6 9.05-.25 13.6.17 18.1a19.9 19.9 0 0 0 6.04 3.05c.49-.66.92-1.36 1.3-2.1a12.9 12.9 0 0 1-2.04-.98c.17-.13.34-.26.5-.4a14.2 14.2 0 0 0 12.06 0l.5.4c-.65.39-1.33.71-2.04.98.37.74.81 1.44 1.3 2.1a19.8 19.8 0 0 0 6.04-3.05c.5-5.22-.84-9.73-3.51-13.73ZM8.02 15.33c-1.18 0-2.15-1.08-2.15-2.42 0-1.33.95-2.42 2.15-2.42 1.2 0 2.17 1.1 2.15 2.42 0 1.34-.95 2.42-2.15 2.42Zm7.96 0c-1.18 0-2.15-1.08-2.15-2.42 0-1.33.95-2.42 2.15-2.42 1.2 0 2.17 1.1 2.15 2.42 0 1.34-.94 2.42-2.15 2.42Z" />
    </svg>
  );
}

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <div className="flex items-center gap-2">
          <BrandLogo className="h-6 w-auto" />
          <span>OpenAthlete</span>
        </div>
      ),
    },
    githubUrl: GITHUB_URL,
    links: [
      {
        type: "icon",
        label: "Discord",
        text: "Discord",
        icon: <DiscordIcon />,
        url: DISCORD_URL,
        external: true,
      },
      {
        type: "icon",
        label: "YouTube",
        text: "YouTube",
        icon: <Youtube />,
        url: YOUTUBE_URL,
        external: true,
      },
      {
        type: "icon",
        label: "Instagram",
        text: "Instagram",
        icon: <Instagram />,
        url: INSTAGRAM_URL,
        external: true,
      },
    ],
  };
}
