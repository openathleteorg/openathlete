import { describe, expect, it } from 'vitest';

import type { Event } from '@openathlete/shared';

import { teamDay } from './team-day';

const day = new Date(2026, 11, 22);
const event = (values: object) =>
  ({ startDate: new Date(2026, 11, 22, 8), ...values }) as unknown as Event;

describe('teamDay', () => {
  it('counts a done session once and names who has nothing', () => {
    const result = teamDay(
      [
        event({ eventId: 1, athleteId: 2, type: 'TRAINING' }),
        event({
          eventId: 2,
          athleteId: 1,
          type: 'TRAINING',
          relatedActivity: { eventId: 3 },
        }),
        event({ eventId: 3, athleteId: 1, type: 'ACTIVITY' }),
        // Another day, and someone the coach no longer follows
        event({
          eventId: 4,
          athleteId: 3,
          type: 'TRAINING',
          startDate: new Date(2026, 11, 23),
        }),
        event({ eventId: 5, athleteId: 9, type: 'TRAINING' }),
      ],
      [1, 2, 3],
      day,
    );
    expect(result.sessions.map((item) => item.eventId)).toEqual([2, 1]);
    expect(result).toMatchObject({ planned: 2, done: 1, free: [3] });
  });
});
