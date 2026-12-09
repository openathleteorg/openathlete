import { m } from '@/paraglide/messages';

import { WorldLogo } from './world-logo';

/** On a session World can ride: the wordmark, small, after its name */
export function WorldCalendarMark() {
  return (
    <span className="ml-1 inline-flex align-[-1px]" data-world-mark>
      <WorldLogo
        variant="wordmark-light"
        className="h-2.5 w-auto dark:hidden"
        decorative
      />
      <WorldLogo
        variant="wordmark"
        className="hidden h-2.5 w-auto dark:block"
        decorative
      />
      <span className="sr-only">{m.world_calendar_mark()}</span>
    </span>
  );
}
