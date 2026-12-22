import { describe, expect, it } from 'vitest';

import { EVENT_TYPE, type Event } from '@openathlete/shared';

import { weekStory } from './week-story';

const activity = (day: number, movingTime: number) =>
  ({
    eventId: day,
    type: EVENT_TYPE.ACTIVITY,
    startDate: new Date(2026, 11, day, 18),
    movingTime,
  }) as unknown as Event;
const planned = (day: number, goalDuration: number) =>
  ({
    eventId: 100 + day,
    type: EVENT_TYPE.TRAINING,
    startDate: new Date(2026, 11, day, 18),
    goalDuration,
  }) as unknown as Event;
const events = [
  activity(9, 3600),
  activity(14, 1800),
  activity(20, 3600),
  planned(22, 7200),
];

describe('weekStory', () => {
  it('tells on Sunday the week that ends', () => {
    const story = weekStory(events, new Date(2026, 11, 20, 20))!;
    expect(story.activities).toBe(2);
    expect(story.week.duration.done).toBe(5400);
    expect(story.change).toBe(0.5);
    expect(story.best.eventId).toBe(20);
    expect(story.nextBegan).toBe(false);
    expect(story.next.duration.planned).toBe(7200);
  });

  it('tells the same week on Monday, then nothing', () => {
    expect(weekStory(events, new Date(2026, 11, 21, 8))?.activities).toBe(2);
    expect(weekStory(events, new Date(2026, 11, 22, 8))).toBeNull();
  });

  it('says nothing of a week without an activity', () => {
    expect(weekStory([planned(16, 600)], new Date(2026, 11, 20))).toBeNull();
  });
});
