import {
  type ComplianceStatus,
  getCompliance,
  isPlannedEvent,
} from '@/components/calendar/utils/compliance';
import { addDays, isSameDay } from 'date-fns';

import { EVENT_TYPE, type Event } from '@openathlete/shared';

export interface WeekDay {
  date: Date;
  /** The worst outcome of the day's sessions; null on a day without any */
  status: ComplianceStatus | null;
}

const WORST_FIRST: ComplianceStatus[] = [
  'missed',
  'off',
  'partial',
  'pending',
  'complete',
];

/** How each of the seven days went, or what they still hold. */
export function weekDays(
  events: Event[],
  monday: Date,
  now: Date = new Date(),
): WeekDay[] {
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(monday, index);
    const statuses = events
      .filter((event) => isSameDay(event.startDate, date))
      .flatMap((event): ComplianceStatus[] =>
        isPlannedEvent(event)
          ? [getCompliance(event, now).status]
          : // Trained without a plan: done all the same
            event.type === EVENT_TYPE.ACTIVITY
            ? ['complete']
            : [],
      );
    return {
      date,
      status: WORST_FIRST.find((status) => statuses.includes(status)) ?? null,
    };
  });
}
