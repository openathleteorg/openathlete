import { m } from '@/paraglide/messages';
import { toast } from 'sonner';

import { Cycle, Event } from '@openathlete/shared';

import { isPlannedEvent, isSessionDone } from './compliance';
import { possibleSportsText, sportNames } from './cycle-kind';
import { periodsAgainst } from './unavailability';

/** "Not possible during “Trip”: Cycling", and what the period leaves */
export const periodNotice = (
  cycle: Pick<Cycle, 'name' | 'allowedSports'>,
  sport: Cycle['allowedSports'][number],
) => ({
  title: m.period_sport_not_possible({
    name: cycle.name,
    sport: sportNames([sport]),
  }),
  detail: possibleSportsText(cycle) ?? m.cycle_no_training(),
});

/**
 * Says when sessions just planned, moved or copied land in a period that does
 * not leave their sport possible. A notice only: the plan may be deliberate.
 */
export function noticePeriods(events: Event[], cycles: Cycle[] | undefined) {
  const against = events.flatMap((event) => {
    if (!isPlannedEvent(event) || isSessionDone(event)) return [];
    const [cycle] = periodsAgainst(event, cycles);
    return cycle ? [{ cycle, sport: event.sport }] : [];
  });
  if (against.length === 0) return;
  if (against.length > 1) {
    toast.warning(m.period_sessions_not_possible({ count: against.length }));
    return;
  }
  const { title, detail } = periodNotice(against[0].cycle, against[0].sport);
  toast.warning(title, { description: detail });
}
