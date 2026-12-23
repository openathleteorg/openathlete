import { describe, expect, it } from 'vitest';

import { EVENT_TYPE, type Event } from '@openathlete/shared';

import { weekDays } from './week-days';

const monday = new Date(2026, 11, 21);
const now = new Date(2026, 11, 23, 9);
const on = (day: number, event: object) =>
  ({ startDate: new Date(2026, 11, day, 18), ...event }) as unknown as Event;
const training = (day: number, activity?: object) =>
  on(day, {
    type: EVENT_TYPE.TRAINING,
    goalDuration: 3600,
    relatedActivity: activity,
  });

describe('weekDays', () => {
  it('reads each day from its sessions', () => {
    const days = weekDays(
      [
        training(21, { movingTime: 3600 }),
        training(22),
        training(23),
        on(24, { type: EVENT_TYPE.NOTE }),
        on(27, { type: EVENT_TYPE.ACTIVITY }),
        training(28),
      ],
      monday,
      now,
    );
    expect(days.map((day) => day.status)).toEqual([
      'complete',
      'missed',
      'pending',
      null,
      null,
      null,
      'complete',
    ]);
  });

  it('keeps the worst outcome of a day with several sessions', () => {
    const [first] = weekDays(
      [training(21, { movingTime: 3600 }), training(21)],
      monday,
      now,
    );
    expect(first.status).toBe('missed');
  });
});
