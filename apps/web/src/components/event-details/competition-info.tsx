import { m } from '@/paraglide/messages';
import { ExternalLink, MapPin } from 'lucide-react';

import type { CompetitionEvent } from '@openathlete/shared';

import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';

/** Where a race takes place and its pages; nothing when it has neither */
export function CompetitionInfo({
  event,
}: {
  event: Pick<CompetitionEvent, 'locationName' | 'links'>;
}) {
  const links = event.links ?? [];
  if (!event.locationName && links.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.competition_info_title()}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {event.locationName && (
          <p className="flex items-center gap-2 text-sm">
            <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="sr-only">{m.competition_location()}: </span>
            {event.locationName}
          </p>
        )}
        {links.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {links.map((link) => (
              <li key={link.url}>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-muted md:min-h-9"
                >
                  {link.label}
                  <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
