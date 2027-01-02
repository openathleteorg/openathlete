import { EventAPI, usePlanForAthletesMutation } from '@/api/event';
import { useCalendarContext } from '@/components/calendar/hooks/use-calendar-context';
import { useShiftActions } from '@/components/calendar/hooks/use-shift-actions';
import { noticePeriods } from '@/components/calendar/utils/period-notice';
import { undoable } from '@/components/calendar/utils/undo';
import { toastMissingTargets } from '@/components/missing-targets/toast-missing-targets';
import { m } from '@/paraglide/messages';
import { DragEndEvent } from '@dnd-kit/core';
import { useQueryClient } from '@tanstack/react-query';
import { parseISO } from 'date-fns';
import { toast } from 'sonner';

import { EVENT_TYPE, Event } from '@openathlete/shared';

import { BoardCell, dropOf } from './board';

/**
 * The copy as the periods see it: the call returns ids only. It is still to
 * do, even when the original was marked done.
 */
const landedOn = (event: Event, { athleteId, day }: BoardCell): Event => {
  const place = { athleteId, startDate: parseISO(day) };
  return event.type === EVENT_TYPE.TRAINING
    ? { ...event, ...place, doneAt: null }
    : { ...event, ...place };
};

/**
 * Moves the dropped session, or copies it to the other athlete, as the
 * calendar does: with an Undo in the toast, and a notice when the day is in a
 * period that does not leave its sport.
 */
export function useBoardDrop(nameOf: (athleteId: number) => string) {
  const queryClient = useQueryClient();
  const { cycles } = useCalendarContext();
  const { move } = useShiftActions();
  const { mutateAsync: plan } = usePlanForAthletesMutation();

  const copy = async (event: Event, cell: BoardCell) => {
    const { athleteId, day } = cell;
    try {
      const { batchId } = await plan({
        source: { kind: 'events', eventIds: [event.eventId] },
        athleteIds: [athleteId],
        date: day,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      undoable(
        m.side_by_side_copied({
          session: event.name,
          athlete: nameOf(athleteId),
        }),
        async () => {
          await EventAPI.undoBatch(batchId);
          await queryClient.invalidateQueries();
        },
      );
      noticePeriods([landedOn(event, cell)], cycles);
    } catch (error) {
      if (!toastMissingTargets(error))
        toast.error(m.plan_for_athletes_failed());
    }
  };

  return async ({ active, over }: DragEndEvent) => {
    const event = active.data.current?.event as Event | undefined;
    const cell = over?.data.current?.cell as BoardCell | undefined;
    const drop = event && cell && dropOf(event, cell);
    if (!drop) return;
    if (drop.kind === 'move') await move([event.eventId], drop.offsetDays);
    else await copy(event, cell);
  };
}
