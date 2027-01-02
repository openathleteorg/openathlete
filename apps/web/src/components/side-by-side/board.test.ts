import { describe, expect, it } from 'vitest';

import { CYCLE_KIND, Cycle, EVENT_TYPE, Event } from '@openathlete/shared';

import {
  boardWeeks,
  dayKey,
  dropOf,
  eventsByDay,
  pickPair,
  unavailableOn,
} from './board';

const event = (over: Partial<Record<string, unknown>> = {}) =>
  ({
    eventId: 1,
    athleteId: 1,
    type: EVENT_TYPE.TRAINING,
    name: 'Run',
    startDate: new Date(2026, 9, 24, 18, 0),
    endDate: new Date(2026, 9, 24, 19, 0),
    ...over,
  }) as unknown as Event;

describe('unavailableOn', () => {
  const cycle = (kind: CYCLE_KIND, endDate: Date) =>
    ({ kind, startDate: new Date(2026, 9, 20), endDate }) as unknown as Cycle;

  it('covers the first and the last day, whatever the hour it ends at', () => {
    for (const end of [
      new Date(2026, 9, 22),
      new Date(2026, 9, 22, 23, 59, 59),
    ]) {
      const cycles = [cycle(CYCLE_KIND.ILLNESS, end)];
      const on = (day: string) => unavailableOn(cycles, day).length;
      expect(
        ['2026-10-19', '2026-10-20', '2026-10-22', '2026-10-23'].map(on),
      ).toEqual([0, 1, 1, 0]);
    }
  });

  it('leaves training blocks out', () => {
    const block = cycle(CYCLE_KIND.TRAINING, new Date(2026, 9, 30));
    expect(unavailableOn([block], '2026-10-21')).toEqual([]);
  });
});

describe('boardWeeks', () => {
  it('keeps local days across the change to winter time', () => {
    const weeks = boardWeeks(new Date(2026, 9, 19), 2);
    expect(weeks).toHaveLength(2);
    expect(weeks.flat().map(dayKey)).toEqual([
      '2026-10-19',
      '2026-10-20',
      '2026-10-21',
      '2026-10-22',
      '2026-10-23',
      '2026-10-24',
      '2026-10-25',
      '2026-10-26',
      '2026-10-27',
      '2026-10-28',
      '2026-10-29',
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
    ]);
  });
});

describe('eventsByDay', () => {
  it('sorts a day by time and shows a done session once', () => {
    const evening = event({ eventId: 1 });
    const morning = event({
      eventId: 2,
      startDate: new Date(2026, 9, 24, 7, 0),
    });
    const done = event({ eventId: 3, relatedActivity: { eventId: 4 } });
    const days = eventsByDay([evening, morning, done]);
    expect(days.get('2026-10-24')?.map((e) => e.eventId)).toEqual([2, 1]);
  });

  it('leaves out questionnaires', () => {
    expect(eventsByDay([event({ type: EVENT_TYPE.QUESTIONNAIRE })]).size).toBe(
      0,
    );
  });
});

describe('dropOf', () => {
  const on = (day: string, athleteId = 1) =>
    dropOf(event(), { athleteId, day });

  it('moves by whole days, over the time change too', () => {
    expect(on('2026-10-26')).toEqual({ kind: 'move', offsetDays: 2 });
    expect(on('2026-10-23')).toEqual({ kind: 'move', offsetDays: -1 });
    expect(on('2026-10-24')).toBeNull();
  });

  it('copies to the other athlete, on the same day too', () => {
    expect(on('2026-10-26', 2)).toEqual({ kind: 'copy' });
    expect(on('2026-10-24', 2)).toEqual({ kind: 'copy' });
  });

  it('leaves activities alone', () => {
    const activity = event({ type: EVENT_TYPE.ACTIVITY });
    for (const athleteId of [1, 2])
      expect(dropOf(activity, { athleteId, day: '2026-10-26' })).toBeNull();
  });
});

describe('pickPair', () => {
  it('takes the pair of the address', () => {
    expect(pickPair([1, 2, 3], 3, 1)).toEqual([3, 1]);
  });

  it('completes a missing, unknown or doubled athlete', () => {
    expect(pickPair([1, 2, 3], null, null)).toEqual([1, 2]);
    expect(pickPair([1, 2, 3], null, 1)).toEqual([2, 1]);
    expect(pickPair([1, 2, 3], 99, 3)).toEqual([1, 3]);
    expect(pickPair([1, 2, 3], 2, 2)).toEqual([2, 1]);
  });

  it('leaves the second side empty with a single athlete', () => {
    expect(pickPair([1], null, null)).toEqual([1, undefined]);
  });
});
