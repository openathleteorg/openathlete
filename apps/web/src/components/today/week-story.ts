import {
  type WeekTotals,
  summarizeWeek,
} from '@/components/calendar/utils/week-summary';
import { addDays, startOfDay, startOfWeek } from 'date-fns';

import {
  type ActivityEvent,
  EVENT_TYPE,
  type Event,
} from '@openathlete/shared';

export interface WeekStoryData {
  week: WeekTotals;
  /** Against the week before, null when it had no training */
  change: number | null;
  activities: number;
  /** The longest activity of the week */
  best: ActivityEvent;
  next: WeekTotals;
  /** On Monday, what comes next has already begun */
  nextBegan: boolean;
}

/**
 * The week told on Sunday, and still on Monday for the one that just ended.
 * Nothing on other days, nor for a week without an activity.
 */
export function weekStory(events: Event[], now: Date): WeekStoryData | null {
  const day = now.getDay();
  if (day > 1) return null;
  const monday = startOfWeek(day === 0 ? now : addDays(now, -7), {
    weekStartsOn: 1,
  });
  const between = (from: Date, to: Date) =>
    events.filter(
      ({ startDate }) => startDate >= startOfDay(from) && startDate < to,
    );
  const own = between(monday, addDays(monday, 7));
  const activities = own.filter(
    (event): event is ActivityEvent => event.type === EVENT_TYPE.ACTIVITY,
  );
  if (activities.length === 0) return null;
  const week = summarizeWeek(own, now);
  const before = summarizeWeek(between(addDays(monday, -7), monday), now)
    .duration.done;
  return {
    nextBegan: day === 1,
    week,
    change: before > 0 ? week.duration.done / before - 1 : null,
    activities: activities.length,
    best: activities.reduce((longest, activity) =>
      activity.movingTime > longest.movingTime ? activity : longest,
    ),
    next: summarizeWeek(between(addDays(monday, 7), addDays(monday, 14)), now),
  };
}
