import { CalendarEventDetailsDialog } from '@/components/calendar/calendar-event-details.dialog';
import { CalendarContext } from '@/components/calendar/contexts/calendar-context';
import { CalendarContextType } from '@/components/calendar/types/calendar-context';
import {
  CreateEventDialog,
  DialogEventType,
  isDialogEvent,
} from '@/components/create-event-dialog';
import { CreateEventFromTemplateDialog } from '@/components/create-event-from-template-dialog/create-event-from-template.dialog';
import { useEffect, useMemo, useState } from 'react';

import { Cycle, Event } from '@openathlete/shared';

/** What the coach opened on the board, and whose calendar it belongs to */
export type BoardAction = { athleteId: number } & (
  | { kind: 'open'; eventId: number }
  | { kind: 'create'; date: Date; type: DialogEventType }
  | { kind: 'template'; date: Date }
);

/** The calendar's own dialogs, given the calendar of the athlete they act on */
export function BoardDialogs({
  action,
  events,
  cycles,
  onOpen,
  onClose,
}: {
  action: BoardAction;
  events: Event[];
  cycles: Cycle[];
  /** Another event of the same athlete, from the one shown */
  onOpen: (eventId: number) => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  // All the dialogs read of the calendar
  const context = useMemo(
    () =>
      ({
        athleteId: action.athleteId,
        events,
        cycles,
        openEventDetails: onOpen,
      }) as CalendarContextType,
    [action.athleteId, events, cycles, onOpen],
  );
  const event =
    action.kind === 'open'
      ? events.find(({ eventId }) => eventId === action.eventId)
      : undefined;

  // Deleted, or moved out of the weeks shown: without this its dialog would
  // come back by itself once the coach pages to the week it is in
  const gone = action.kind === 'open' && !event;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);

  return (
    <CalendarContext.Provider value={context}>
      {action.kind === 'create' && (
        <CreateEventDialog
          open
          onClose={onClose}
          date={action.date}
          type={action.type}
          athleteId={action.athleteId}
        />
      )}
      {action.kind === 'template' && (
        <CreateEventFromTemplateDialog
          open
          onClose={onClose}
          date={action.date}
        />
      )}
      {event && (
        <CalendarEventDetailsDialog
          open
          onClose={onClose}
          event={event}
          onEditEvent={() => setEditing(true)}
        />
      )}
      {editing && event && isDialogEvent(event) && (
        <CreateEventDialog
          open
          onClose={() => setEditing(false)}
          event={event}
          onDeleted={onClose}
        />
      )}
    </CalendarContext.Provider>
  );
}
