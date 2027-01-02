import { CompetitionPriorityBadge } from '@/components/calendar/competition-priority-badge';
import { ComplianceBadge } from '@/components/calendar/compliance-badge';
import {
  getCompliance,
  isPlannedEvent,
} from '@/components/calendar/utils/compliance';
import { formatCompactDuration } from '@/components/calendar/utils/week-summary';
import { SportIcon } from '@/components/sport-icon/sport-icon';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import { useDraggable } from '@dnd-kit/core';

import { EVENT_TYPE, Event } from '@openathlete/shared';

function SessionContent({ event }: { event: Event }) {
  const planned = isPlannedEvent(event) ? event : undefined;
  const duration =
    planned?.goalDuration ??
    ('movingTime' in event ? event.movingTime : undefined);
  return (
    <>
      <span className="flex min-w-0 items-center gap-1.5">
        {'sport' in event && event.sport && (
          <SportIcon sport={event.sport} decorative className="shrink-0" />
        )}
        {'priority' in event && (
          <CompetitionPriorityBadge priority={event.priority} />
        )}
        <span className="truncate font-medium">{event.name}</span>
      </span>
      <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground tabular-nums">
        {/* The time is what two athletes are brought together by */}
        {event.startDate.toLocaleTimeString(getDateLocale(getLocale()), {
          hour: '2-digit',
          minute: '2-digit',
        })}
        {!!duration && <span>· {formatCompactDuration(duration)}</span>}
        {planned && <ComplianceBadge compliance={getCompliance(planned)} />}
      </span>
    </>
  );
}

const CARD =
  'flex w-full min-h-11 flex-col justify-center gap-0.5 rounded-md border px-2 py-1.5 text-left text-sm select-none';

/** One session of the board: a click opens it, a drag plans it elsewhere */
export function BoardSession({
  event,
  onOpen,
}: {
  event: Event;
  onOpen: () => void;
}) {
  const done = event.type === EVENT_TYPE.ACTIVITY;
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: event.eventId,
    data: { event },
    disabled: done,
  });
  return (
    <button
      type="button"
      ref={setNodeRef}
      {...listeners}
      onClick={onOpen}
      className={cn(
        CARD,
        'hover:border-primary/40',
        done ? 'bg-muted/60' : 'cursor-grab bg-card shadow-xs',
        isDragging && 'opacity-40',
      )}
      data-board-session={event.eventId}
    >
      <SessionContent event={event} />
    </button>
  );
}

/** The card under the pointer while it is dragged */
export function BoardSessionGhost({ event }: { event: Event }) {
  return (
    <div
      className={cn(
        CARD,
        'cursor-grabbing bg-card shadow-lg ring-2 ring-primary',
      )}
    >
      <SessionContent event={event} />
    </div>
  );
}
