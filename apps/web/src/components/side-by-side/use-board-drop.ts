import { useShiftActions } from '@/components/calendar/hooks/use-shift-actions';
import { DragEndEvent } from '@dnd-kit/core';

import { Event } from '@openathlete/shared';

import { BoardCell, moveOf } from './board';

/**
 * Moves the dropped session as the calendar does: with an Undo in the toast,
 * and a notice when the day is in a period that does not leave its sport.
 */
export function useBoardDrop() {
  const { move } = useShiftActions();
  return async ({ active, over }: DragEndEvent) => {
    const event = active.data.current?.event as Event | undefined;
    const cell = over?.data.current?.cell as BoardCell | undefined;
    const offsetDays = event && cell && moveOf(event, cell);
    if (offsetDays) await move([event.eventId], offsetDays);
  };
}
